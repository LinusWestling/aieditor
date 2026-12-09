import type { AgentBackendInfo, ApprovalMode, ProviderId } from '@aieditor/shared';
import { forwardRef, type ReactNode, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { ModeMenu, ModePill, nextMode } from './Modes.tsx';

export interface ComposerHandle {
  focus: (placeholder?: string) => void;
}

/**
 * The composer under every chat: text, approval-mode pill (ag-mode, ⇧⇥), agent/model pill,
 * stop (esc) and send (⏎). `picker` replaces the agent pill (ag-empty: pick who does it).
 */
export const Composer = forwardRef<
  ComposerHandle,
  {
    placeholder: string;
    mode: ApprovalMode;
    info: AgentBackendInfo | undefined;
    provider: ProviderId;
    model?: string | undefined;
    working: boolean;
    disabled?: boolean;
    picker?: ReactNode;
    onSend: (text: string) => Promise<boolean> | boolean;
    onStop?: () => void;
    onMode: (m: ApprovalMode) => void;
  }
>(function Composer(p, ref) {
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);
  const [ph, setPh] = useState<string | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({
    focus: (placeholder) => {
      if (placeholder) setPh(placeholder);
      ta.current?.focus();
    },
  }));
  // Grow with the text (up to ~40% of the window), back to one line after sending.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the text changes
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, Math.max(120, window.innerHeight * 0.4))}px`;
  }, [text]);
  const send = async () => {
    const t = text.trim();
    if (!t || p.disabled) return;
    if (await p.onSend(t)) {
      setText('');
      setPh(null);
    }
  };
  return (
    <div className="cmp ag-cmp" style={{ position: 'relative' }} data-testid="composer">
      {menu && (
        <ModeMenu
          cur={p.mode}
          info={p.info}
          provider={p.provider}
          onPick={(m) => {
            setMenu(false);
            p.onMode(m);
          }}
          onClose={() => setMenu(false)}
        />
      )}
      <textarea
        ref={ta}
        placeholder={ph ?? p.placeholder}
        value={text}
        rows={1}
        disabled={p.disabled}
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            void send();
          } else if (e.key === 'Tab' && e.shiftKey) {
            e.preventDefault();
            p.onMode(nextMode(p.mode, p.info));
          } else if (e.key === 'Escape' && p.working && p.onStop) {
            e.preventDefault();
            p.onStop();
          }
        }}
      />
      <div className="ft">
        <span className="btn icon sm ghost" title="Attach file">
          <Icon name="clip" size="s" />
        </span>
        <span className="btn icon sm ghost" title="Commands & skills">
          <Icon name="slash" size="s" />
        </span>
        <ModePill mode={p.mode} onClick={() => setMenu((m) => !m)} />
        <span className="sp" />
        {p.picker ?? (
          <span className="pill ghost sm ag-cmp-agent" style={{ height: 26 }}>
            <Avatar provider={p.provider} size="s" />
            <span className="xs t2 ell" title={p.model || 'CLI default model'}>
              {p.model || p.info?.backend.replace(/-acp$/, '') || 'default'}
            </span>
          </span>
        )}
        {p.working && p.onStop && (
          <button type="button" className="stopb" title="Stop (esc)" onClick={p.onStop} data-testid="stop">
            <i />
          </button>
        )}
        <button
          type="button"
          className={`send${text.trim() && !p.disabled ? '' : ' off'}`}
          title="Send (⏎)"
          onClick={() => void send()}
          data-testid="send"
        >
          <Icon name="send" size="s" />
        </button>
      </div>
    </div>
  );
});
