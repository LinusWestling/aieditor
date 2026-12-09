import { type ReactNode, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../design/Icon.tsx';

export interface ToastAction {
  label: string;
  icon?: string;
  primary?: boolean;
  run: () => void;
}

export interface GitToast {
  id: number;
  ok: boolean;
  title: string;
  /** Output block: the command and git's own words (D10). */
  command?: string;
  output?: string;
  actions?: ToastAction[];
}

let toasts: GitToast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => {
  for (const s of subs) s();
};

/** Success toasts fade after a few seconds; errors stay until dismissed (cr-push-ok, cr-push-err). */
export function pushToast(t: Omit<GitToast, 'id'>): number {
  const id = ++seq;
  toasts = [...toasts.filter((x) => x.ok === false || x.title !== t.title).slice(-2), { ...t, id }];
  emit();
  if (t.ok) setTimeout(() => dismissToast(id), t.actions?.length ? 12000 : 6000);
  return id;
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};

function OutputBlock({ command, output }: { command?: string | undefined; output?: string | undefined }) {
  const lines = (output ?? '').split('\n').filter((l) => l.length > 0);
  if (!command && lines.length === 0) return null;
  return (
    <div className="out">
      {command && <i>$ {command}</i>}
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static output lines
        <span key={i}>
          {'\n'}
          {/(rejected|error|fatal|failed|conflict)/i.test(l) ? <em>{l}</em> : l}
        </span>
      ))}
    </div>
  );
}

function ToastCard({ t }: { t: GitToast }) {
  return (
    <div className={`toast ${t.ok ? '' : 'bad'}`} role={t.ok ? 'status' : 'alert'} data-testid="git-toast">
      <div className="h">
        {t.ok ? (
          <span className="ck">
            <span className="ic ok">
              <Icon name="check" size="s" />
            </span>
          </span>
        ) : (
          <span className="dot err" />
        )}
        <b className="sm">{t.title}</b>
        <span className="sp" />
        <button
          type="button"
          className="btn icon sm ghost"
          title="Dismiss"
          onClick={() => dismissToast(t.id)}
        >
          <Icon name="x" size="s" />
        </button>
      </div>
      <OutputBlock command={t.command} output={t.output} />
      {t.actions && t.actions.length > 0 && (
        <div className="ft">
          {t.actions.map((a) => (
            <button
              type="button"
              key={a.label}
              className={`btn sm ${a.primary ? 'pri' : 'ghost'}`}
              onClick={() => {
                a.run();
                if (a.label !== 'Copy output') dismissToast(t.id);
              }}
            >
              {a.icon && <Icon name={a.icon} size="s" />}
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Renders the stack into the app window (so it shows on every tab, like the wireframe's overlay). */
export function GitToasts(): ReactNode {
  const list = useSyncExternalStore(
    subscribe,
    () => toasts,
    () => toasts,
  );
  const host = document.querySelector('.win.app');
  if (!host || list.length === 0) return null;
  return createPortal(
    <div className="toasts" data-testid="git-toasts">
      {list.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>,
    host,
  );
}
