import type { TerminalInfo, WorktreeInfo } from '@aieditor/shared';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useFocusReturn } from '../../shell/useFocusReturn.ts';
import { useApp } from '../../state/app.tsx';
import './terminal.css';
import { XtermView } from './XtermView.tsx';

/**
 * Terminal drawer (D15, sh-terminal): slides up under any tab, one shell per repo or worktree,
 * ⌃` toggles it. Desktop only: the phone build never shows it and the daemon refuses
 * `terminal.*` for device clients.
 */

/* Open/closed state shared by the top-bar button and the drawer (mounted in different places). */
let drawerOpen = false;
const subs = new Set<() => void>();
const drawer = {
  get: () => drawerOpen,
  set(v: boolean) {
    drawerOpen = v;
    for (const s of subs) s();
  },
  subscribe(fn: () => void) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
};
const useDrawerOpen = () => useSyncExternalStore(drawer.subscribe, drawer.get);

export function TerminalButton() {
  const { api } = useApp();
  const open = useDrawerOpen();
  if (api.role !== 'desktop') return null;
  return (
    <button
      type="button"
      className={`btn icon ghost desk${open ? ' on' : ''}`}
      title="Terminal (⌃`)"
      aria-pressed={open}
      data-testid="terminal-button"
      onClick={() => drawer.set(!drawer.get())}
    >
      <Icon name="term" />
    </button>
  );
}

interface Checkout {
  path: string;
  label: string;
}

export function TerminalDrawer() {
  const { api, repo, toast, conn } = useApp();
  const open = useDrawerOpen();
  useFocusReturn(open, '.term-drawer');
  const [shells, setShells] = useState<TerminalInfo[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [checkouts, setCheckouts] = useState<Checkout[]>([]);
  const [picking, setPicking] = useState(false);
  const desktop = api.role === 'desktop';
  /** Tab titles for shells started by `app:terminal-run` (e.g. "Claude Code sign-in"). */
  const [titles, setTitles] = useState<Record<string, string>>({});
  /** Height the user dragged to, remembered across launches (null: the CSS default). */
  const [height, setHeight] = useState<number | null>(() => {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const setDrawerHeight = useCallback((px: number) => {
    const h = Math.round(Math.min(Math.max(px, 120), window.innerHeight * 0.7));
    setHeight(h);
    localStorage.setItem(HEIGHT_KEY, String(h));
  }, []);
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget.parentElement as HTMLElement;
    const y0 = e.clientY;
    const h0 = el.offsetHeight;
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setDrawerHeight(h0 + y0 - ev.clientY);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  /** A run request is opening its own shell: the first-open effect must not add a default one. */
  const running = useRef(false);

  // ⌃` (Ctrl+backquote) toggles the drawer on every platform, like VS Code.
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'Backquote' || e.key === '`')) {
        e.preventDefault();
        drawer.set(!drawer.get());
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [desktop]);

  const refresh = useCallback(async () => {
    if (!repo || !desktop || conn !== 'open') return [];
    const list = (await api.call('terminal.list', { repoId: repo.id })).filter(
      (t) => !t.sessionId && t.alive,
    );
    setShells(list);
    return list;
  }, [api, repo, desktop, conn]);

  // Checkouts of this repo: the main checkout plus linked worktrees (worktree.list, W4) when available.
  useEffect(() => {
    if (!repo || !desktop || conn !== 'open') return;
    const main: Checkout = { path: repo.mainPath || repo.path, label: 'main checkout' };
    api
      .call('worktree.list', { repoId: repo.id })
      .then((wts: WorktreeInfo[]) =>
        setCheckouts([
          main,
          ...wts.filter((w) => !w.isMain).map((w) => ({ path: w.path, label: `wt/${basename(w.path)}` })),
        ]),
      )
      // Until W4's worktree.list lands: branches checked out in linked worktrees (W1's git.branches).
      .catch(() =>
        api.call('git.branches', { repoId: repo.id }).then((bs) =>
          setCheckouts([
            main,
            ...bs
              .filter((b) => !b.remote && b.worktreePath && b.worktreePath !== main.path)
              .map((b) => ({
                path: b.worktreePath as string,
                label: `wt/${basename(b.worktreePath as string)}`,
              })),
          ]),
        ),
      )
      .catch(() => setCheckouts([main]));
  }, [api, repo, desktop, conn]);

  const openShell = useCallback(
    async (cwd?: string) => {
      if (!repo) return;
      try {
        const t = await api.call('terminal.open', { repoId: repo.id, cwd, cols: 120, rows: 12 });
        setShells((s) => [...s.filter((x) => x.id !== t.id), t]);
        setActive(t.id);
        // The shell drew its prompt at 120×12, then redraws it at the drawer's real size, which can
        // leave a blank first line: Ctrl-L once the fit has settled starts it clean.
        setTimeout(() => {
          api.call('terminal.write', { terminalId: t.id, data: '\x0c' }).catch(() => {});
        }, 450);
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    },
    [api, repo, toast],
  );

  // W2's ag-login-term (and anyone else): run a CLI's own command in a new drawer tab.
  // `accepted` must be set synchronously; without it the caller shows the command to copy.
  useEffect(() => {
    if (!desktop || !repo || conn !== 'open') return;
    const onRun = (e: Event) => {
      const d = (e as CustomEvent<TerminalRunDetail>).detail;
      if (!d || !Array.isArray(d.command) || d.command.length === 0 || d.accepted) return;
      d.accepted = true;
      running.current = true;
      drawer.set(true);
      api
        .call('terminal.open', { repoId: repo.id, cwd: d.cwd, cols: 120, rows: 12 })
        .then(async (t) => {
          setShells((s) => [...s.filter((x) => x.id !== t.id), t]);
          setTitles((m) => ({ ...m, [t.id]: d.title }));
          setActive(t.id);
          await api.call('terminal.write', { terminalId: t.id, data: `${shellLine(d.command)}\r` });
        })
        .catch((err: Error) => toast(err.message, 'error'))
        .finally(() => {
          running.current = false;
        });
    };
    window.addEventListener('app:terminal-run', onRun);
    return () => window.removeEventListener('app:terminal-run', onRun);
  }, [api, repo, desktop, conn, toast]);

  // First open: show the existing shells, or start one in the main checkout.
  useEffect(() => {
    if (!open || !repo) return;
    let live = true;
    refresh().then((list) => {
      if (!live) return;
      if (list.length === 0 && !running.current) void openShell();
      else setActive((a) => (a && list.some((t) => t.id === a) ? a : (list[0]?.id ?? null)));
    });
    return () => {
      live = false;
    };
  }, [open, repo, refresh, openShell]);

  useEvent('terminal.exit', (d) => {
    setShells((s) => {
      if (!s.some((t) => t.id === d.terminalId)) return s;
      const next = s.filter((t) => t.id !== d.terminalId);
      setActive((a) => (a === d.terminalId ? (next[0]?.id ?? null) : a));
      // The last shell closed (or exited): hide the drawer, like VS Code; ⌃` starts a new one.
      if (next.length === 0) queueMicrotask(() => drawer.set(false));
      return next;
    });
  });

  if (!desktop || !open) return null;
  const current = shells.find((t) => t.id === active) ?? null;
  const labelFor = (t: TerminalInfo) => {
    const title = titles[t.id];
    if (title) return title.length > 32 ? `${title.slice(0, 31)}…` : title;
    const c = checkouts.find((x) => x.path === t.cwd);
    const base = c?.label ?? basename(t.cwd);
    const same = shells.filter((s) => s.cwd === t.cwd);
    return same.length > 1 ? `${base} · ${same.indexOf(t) + 1}` : base;
  };

  const close = (id: string) => api.call('terminal.close', { terminalId: id }).catch(() => {});

  return (
    <div
      className="panel drawer term-drawer"
      data-testid="terminal-drawer"
      style={height ? { height } : undefined}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable splitter, not a static rule */}
      <div
        className="term-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize terminal"
        aria-valuenow={height ?? 250}
        aria-valuemin={120}
        aria-valuemax={Math.round(window.innerHeight * 0.7)}
        tabIndex={0}
        title="Drag to resize"
        onPointerDown={startResize}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const el = e.currentTarget.parentElement as HTMLElement;
          setDrawerHeight(el.offsetHeight + (e.key === 'ArrowUp' ? 24 : -24));
        }}
      />
      <div className="ph" style={{ height: 40 }}>
        <span className="seg" role="tablist">
          {shells.map((t) => (
            <span
              key={t.id}
              role="tab"
              tabIndex={0}
              aria-selected={t.id === active}
              title={titles[t.id] ?? t.cwd}
              className={t.id === active ? 'on' : ''}
              onClick={() => setActive(t.id)}
              onKeyDown={(e) => e.key === 'Enter' && setActive(t.id)}
            >
              {labelFor(t)}
              <button
                type="button"
                className="x"
                title="Close this shell"
                aria-label={`Close shell ${labelFor(t)}`}
                onClick={(e) => {
                  e.stopPropagation();
                  close(t.id);
                }}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <Icon name="x" size="s" />
              </button>
            </span>
          ))}
        </span>
        <span style={{ position: 'relative' }}>
          <button
            type="button"
            className="btn icon sm ghost"
            title="New shell"
            data-testid="terminal-new"
            onClick={() => (checkouts.length > 1 ? setPicking((p) => !p) : openShell(current?.cwd))}
          >
            <Icon name="plus" size="s" />
          </button>
          {picking && (
            <div className="pop term-pick" role="menu">
              {checkouts.map((c) => (
                <div
                  key={c.path}
                  className="it"
                  role="menuitem"
                  tabIndex={0}
                  onClick={() => {
                    setPicking(false);
                    void openShell(c.path);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && openShell(c.path)}
                >
                  <Icon name="term" size="s" />
                  <span>{c.label}</span>
                </div>
              ))}
            </div>
          )}
        </span>
        <span className="sp" />
        <span
          className="chip plain"
          title="Shells run on this computer. The phone app does not show them."
          data-testid="terminal-desktop-only"
        >
          <Icon name="monitor" size="s" />
          Not on phone
        </span>
        <button
          type="button"
          className="btn icon sm ghost"
          title="Hide terminal (⌃`)"
          aria-label="Hide terminal"
          onClick={() => drawer.set(false)}
        >
          <Icon name="cd" size="s" />
        </button>
      </div>
      {current ? (
        <XtermView key={current.id} terminalId={current.id} autoFocus />
      ) : (
        <div className="empty t3 sm">Starting a shell…</div>
      )}
    </div>
  );
}

const HEIGHT_KEY = 'terminal-drawer-height';

function basename(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
}

interface TerminalRunDetail {
  command: string[];
  cwd?: string;
  title: string;
  accepted: boolean;
}

/** argv → one POSIX shell line (each word single-quoted). Windows shells: pending with ConPTY. */
export function shellLine(argv: string[]): string {
  return argv.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ');
}
