import { type PermissionRequest, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

const HEAD: Record<PermissionRequest['kind'], string> = {
  shell: 'wants to run a command',
  network: 'wants to use the network',
  'outside-repo': 'wants to work outside the repository',
  edit: 'wants to edit files',
  mcp: 'wants to use a tool',
  spawn: 'wants to start a new session',
  other: 'needs your permission',
};

const CHIP: Partial<Record<PermissionRequest['kind'], { icon: string; label: string; cls: string }>> = {
  network: { icon: 'globe', label: 'network', cls: 'warn' },
  'outside-repo': { icon: 'folder', label: 'outside repo', cls: 'warn' },
  shell: { icon: 'term', label: 'shell', cls: '' },
  edit: { icon: 'edit', label: 'edit', cls: '' },
};

/**
 * Permission prompt (ag-perm). Shell, network and anything outside the repo asks (D9).
 * Keyboard: ⌘⏎ allow once, ⌘⌫ deny (only for the first card on screen).
 */
export function PermissionCard({
  req,
  provider,
  cwdLabel,
  keys,
  onDenyWithNote,
}: {
  req: PermissionRequest;
  provider: ProviderId;
  cwdLabel: string;
  /** This card takes ⌘⏎ / ⌘⌫. */
  keys: boolean;
  /** Deny, then let the user tell the agent why in the composer. */
  onDenyWithNote?: () => void;
}) {
  const { api, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const allowOnce = req.options.find((o) => o.kind === 'allow_once');
  const allowAlways = req.options.find((o) => o.kind === 'allow_always');
  const rejectOnce =
    req.options.find((o) => o.kind === 'reject_once') ?? req.options.find((o) => o.kind === 'reject_always');
  const others = req.options.filter((o) => o !== allowOnce && o !== allowAlways && o !== rejectOnce);

  const answer = async (optionId: string | undefined, note = false) => {
    if (!optionId || busy) return;
    setBusy(true);
    try {
      await api.call('permission.respond', { requestId: req.id, optionId, ...(note ? { note } : {}) });
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        void answer(allowOnce?.id);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        void answer(rejectOnce?.id);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (req.detail.tool === 'switch_mode') {
    // Plan approval: the CLI's own wording ("Yes, and auto-accept edits", "No, keep planning").
    const yes = req.options.filter((o) => o.kind.startsWith('allow'));
    const no = req.options.filter((o) => o.kind.startsWith('reject'));
    return (
      <div className="tc ask" data-testid="permission-card">
        <div className="h">
          <span className="dot wait" />
          <span className="ttl">{PROVIDERS[provider].label} is ready to leave Plan mode</span>
          <span className="sp" />
          <span className="chip">
            <Icon name="read" size="s" />
            plan
          </span>
        </div>
        <div className="bd stack" style={{ gap: 'var(--s3)' }}>
          <div className="t2 sm">{req.title} Nothing has been changed yet; the plan is above.</div>
          <div className="acts">
            {yes.map((o, i) => (
              <button
                key={o.id}
                type="button"
                className={`btn${i === 0 ? ' pri' : ''}`}
                disabled={busy}
                onClick={() => answer(o.id)}
              >
                {o.label}
                {i === 0 && <span className="k">⌘⏎</span>}
              </button>
            ))}
            <span className="sp" />
            {no.map((o) => (
              <button
                key={o.id}
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => answer(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }
  const chip = CHIP[req.kind];
  const command = req.detail.command;
  const what = command
    ? `Runs in ${cwdLabel}.`
    : req.detail.url
      ? `Fetches ${req.detail.url}.`
      : req.detail.paths?.length && !req.detail.paths.every((p) => req.title.includes(p))
        ? `Touches ${req.detail.paths.join(', ')}.`
        : '';
  const alwaysLabel = allowAlways
    ? command
      ? `Allow “${command.split(/\s+/).slice(0, 2).join(' ')}” this session`
      : allowAlways.label
    : null;
  return (
    <div className="tc ask" data-testid="permission-card">
      <div className="h">
        <span className="dot wait" />
        <span className="ttl">
          {PROVIDERS[provider].label} {HEAD[req.kind]}
        </span>
        <span className="sp" />
        {chip && (
          <span className={`chip ${chip.cls}`}>
            <Icon name={chip.icon} size="s" />
            {chip.label}
          </span>
        )}
      </div>
      {command ? <div className="cmd">{command}</div> : null}
      <div className="bd stack" style={{ borderTop: command ? 0 : undefined, gap: 'var(--s3)' }}>
        <div className="t2 sm">
          {!command && <span className="mono">{req.title}</span>}
          {!command && what ? ' · ' : ''}
          {command && req.title !== command ? `“${req.title}” ` : ''}
          {what}
        </div>
        <div className="acts">
          {allowOnce && (
            <button type="button" className="btn pri" disabled={busy} onClick={() => answer(allowOnce.id)}>
              Allow once <span className="k">⌘⏎</span>
            </button>
          )}
          {allowAlways && (
            <button type="button" className="btn" disabled={busy} onClick={() => answer(allowAlways.id)}>
              {alwaysLabel}
            </button>
          )}
          {others.map((o) => (
            <button key={o.id} type="button" className="btn" disabled={busy} onClick={() => answer(o.id)}>
              {o.label}
            </button>
          ))}
          <span className="sp" />
          {rejectOnce && onDenyWithNote && (
            <button
              type="button"
              className="btn ghost"
              disabled={busy}
              onClick={() => answer(rejectOnce.id, true).then(onDenyWithNote)}
            >
              Deny with note…
            </button>
          )}
          {rejectOnce && (
            <button type="button" className="btn" disabled={busy} onClick={() => answer(rejectOnce.id)}>
              Deny <span className="k">⌘⌫</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
