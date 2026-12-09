import { FitAddon } from '@xterm/addon-fit';
import { Terminal as Xterm } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef } from 'react';
import { useApp } from '../../state/app.tsx';

/**
 * One live PTY (drawer shell or a Claude native session) rendered with xterm.js. Desktop only:
 * `terminal.*` methods are desktop-access in the daemon (D15), the phone never gets a raw shell.
 * Keystrokes typed here go straight to the PTY: this is the user's own keyboard, the one writer
 * the input gate exempts (ARCHITECTURE §4.3 rule 3).
 */
export function XtermView({ terminalId, autoFocus }: { terminalId: string; autoFocus?: boolean }) {
  const { api } = useApp();
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const term = new Xterm({
      allowTransparency: true,
      cursorBlink: true,
      fontFamily: cssVar('--mono') || 'monospace',
      fontSize: 12.5,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: xtermTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);

    // Live output, buffered until the snapshot is painted (the snapshot already holds anything
    // emitted before the daemon answered, because events and the reply share one ordered socket).
    let painted = false;
    const off = api.on('terminal.data', (d) => {
      if (d.terminalId === terminalId && painted) term.write(d.data);
    });
    const offExit = api.on('terminal.exit', (d) => {
      if (d.terminalId === terminalId) term.write('\r\n\x1b[2m[process exited]\x1b[22m\r\n');
    });
    api
      .call('terminal.snapshot', { terminalId })
      .then((s) => {
        term.write(s.data);
        painted = true;
      })
      .catch(() => {
        painted = true;
      });

    const input = term.onData((data) => {
      api.call('terminal.write', { terminalId, data }).catch(() => {});
    });

    let last = '';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resize = () => {
      try {
        fit.fit();
      } catch {
        return;
      }
      const key = `${term.cols}x${term.rows}`;
      if (key === last || term.cols < 10 || term.rows < 2) return;
      last = key;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        api.call('terminal.resize', { terminalId, cols: term.cols, rows: term.rows }).catch(() => {});
      }, 60);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    if (autoFocus) term.focus();

    // Follow the app theme (data-theme on <html>).
    const mo = new MutationObserver(() => {
      term.options.theme = xtermTheme();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => {
      off();
      offExit();
      input.dispose();
      ro.disconnect();
      mo.disconnect();
      if (timer) clearTimeout(timer);
      term.dispose();
    };
  }, [api, terminalId, autoFocus]);

  return (
    <div
      ref={host}
      className="xterm-host"
      data-testid="xterm"
      data-terminal-id={terminalId}
      onMouseDown={(e) => e.stopPropagation()}
    />
  );
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function xtermTheme() {
  const dark = document.documentElement.dataset.theme !== 'light';
  return {
    background: '#00000000',
    foreground: cssVar('--text') || (dark ? '#e6ebf2' : '#171a2b'),
    cursor: cssVar('--ac') || '#3cf2d4',
    cursorAccent: dark ? '#06070a' : '#ffffff',
    selectionBackground: dark ? '#3cf2d440' : '#2f4bff33',
    // Readable ANSI colours on both glass themes.
    ...(dark
      ? {}
      : {
          black: '#171a2b',
          white: '#8a8faf',
          brightWhite: '#555b7d',
          yellow: '#a35d00',
          brightYellow: '#c26e00',
          green: '#0f7a4a',
          brightGreen: '#13965b',
          cyan: '#0b6f86',
          brightCyan: '#0e87a3',
        }),
  };
}
