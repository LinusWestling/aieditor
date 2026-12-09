import { PROVIDERS, type ProviderId, type SpawnRequest } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { usePopover } from '../../../shell/usePopover.ts';
import { useApp } from '../../../state/app.tsx';
import { providerStatus } from '../providerStatus.ts';
import { useAgents } from '../useSessions.ts';

const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/**
 * Spawn approval card (ag-spawn, ag-spawn-kimi, ag-auto limit card). The hub daemon holds the
 * request; nothing starts until this card says so (D24). Agent, model, task and workspace are
 * editable before approving. The task was written by an agent: shown as plain text, never HTML.
 * `phone` lays the same card out for 375 px (W5 mounts it in the phone chat).
 */
export function SpawnCard({ req, phone }: { req: SpawnRequest; phone?: boolean }) {
  const { api, toast } = useApp();
  const [provider, setProvider] = useState<ProviderId>(req.provider);
  const [model, setModel] = useState(req.model ?? '');
  const [effort, setEffort] = useState(req.effort ?? '');
  const { agents } = useAgents();
  const levels = agents?.find((a) => a.backend === providerStatus(provider, agents).backend)?.efforts ?? [];
  const [task, setTask] = useState(req.task);
  const [ownWorktree, setOwnWorktree] = useState(req.worktree === 'new');
  const [autoDelegate, setAutoDelegate] = useState(!!req.parentAutoDelegate);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Agent picker: closes on outside click and Escape.
  const pick = usePopover();

  useEffect(() => setAutoDelegate(!!req.parentAutoDelegate), [req.parentAutoDelegate]);

  const respond = async (approve: boolean, extra: { note?: string; queue?: boolean } = {}) => {
    setBusy(true);
    try {
      await api.call('hub.spawn.respond', {
        requestId: req.id,
        approve,
        ...(approve
          ? {
              provider,
              model: model.trim(),
              effort: levels.includes(effort) ? effort : '',
              worktree: ownWorktree ? ('new' as const) : ('parent' as const),
              ...(task !== req.task ? { task } : {}),
            }
          : {}),
        ...extra,
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const toggleAuto = async () => {
    const next = !autoDelegate;
    setAutoDelegate(next);
    try {
      await api.call('hub.autoDelegate.set', { sessionId: req.parentSessionId, enabled: next });
    } catch (e) {
      setAutoDelegate(!next);
      toast((e as Error).message, 'error');
    }
  };

  const parent = req.parentProvider ? PROVIDERS[req.parentProvider].label : 'An agent';
  const kimi = provider === 'kimi';
  const limit = req.limitReached === true;
  const queued = req.state === 'queued';
  const running = req.runningChildren ?? 0;
  const maxKids = req.maxRunningChildren ?? 4;
  const maxDepth = req.maxDepth ?? 2;
  const footer = `${running} of ${maxKids} children · depth ${req.depth} of ${maxDepth}`;

  if (limit && !queued && provider === req.provider && !kimi) {
    // ag-auto: auto-delegate never goes past the limit; the human decides.
    return (
      <div className="tc ask" data-testid="spawn-card" data-variant="limit">
        <div className="h">
          <span className="dot wait" />
          <span className="ttl">
            Limit reached: {running} of {maxKids} children running
          </span>
          <span className="sp" />
          <span className="chip mono">hub.spawn_session</span>
        </div>
        <div className="bd stack" style={{ gap: 'var(--s3)' }}>
          <div className="sm">
            {parent} asked to start{' '}
            <b>
              {PROVIDERS[provider].label} · “{req.title}”
            </b>
            . Auto-delegate never goes past the limit.
          </div>
          <TaskQuote text={req.task} />
          <div className="acts">
            <button
              type="button"
              className="btn pri"
              disabled={busy}
              onClick={() => respond(true, { queue: true })}
            >
              Queue until one finishes
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => respond(true)}>
              Start anyway, this once
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => respond(false)}>
              Deny
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="tc ask"
      data-testid="spawn-card"
      data-variant={kimi ? 'kimi' : queued ? 'queued' : 'spawn'}
    >
      <div className="h">
        <span className="dot wait" />
        <span className="ttl ell">
          {queued
            ? `Queued: “${req.title}” starts when a child finishes`
            : kimi
              ? `${parent} wants to start a Kimi Code session`
              : `${parent} wants to start a new session`}
        </span>
        <span className="sp" />
        {req.parentAutoDelegate && !phone && (
          <span className="chip ac">
            <Icon name="hub" size="s" />
            auto-delegate on
          </span>
        )}
        {!phone && <span className="chip mono">hub.spawn_session</span>}
      </div>
      <div className="bd stack" style={{ gap: 'var(--s3)' }}>
        {kimi && (
          <div className="note-k" data-testid="kimi-note">
            <Icon name="lock" size="s" />
            <span>
              <b>Kimi membership: interactive use only.</b> Spawns of Kimi Code always ask you, even with
              auto-delegate on.
            </span>
          </div>
        )}
        {limit && !queued && !kimi && <div className="note-k">{req.reason}</div>}
        <div className="field" style={phone ? { gridTemplateColumns: '1fr' } : undefined}>
          <span className="lbl t2 sm" style={{ paddingTop: 5 }}>
            Agent
          </span>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <div ref={pick.ref} style={{ position: 'relative' }}>
              <button
                type="button"
                className="pill"
                style={{ height: 28 }}
                onClick={() => pick.toggle()}
                data-testid="spawn-agent"
              >
                <Avatar provider={provider} size="s" />
                {PROVIDERS[provider].label}
                <Icon name="cd" size="s" />
              </button>
              {pick.open && (
                <div className="pop" style={{ top: 32, left: 0, width: 200 }}>
                  {PROVIDER_IDS.map((p) => (
                    <button
                      type="button"
                      key={p}
                      className={`it${p === provider ? ' on' : ''}`}
                      onClick={() => {
                        setProvider(p);
                        pick.setOpen(false);
                      }}
                    >
                      <Avatar provider={p} size="s" />
                      {PROVIDERS[p].label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input
              className="in mono"
              style={{ height: 28, width: 150 }}
              placeholder="default model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              aria-label="Model"
            />
            {levels.length > 0 && (
              <select
                className="in"
                style={{ height: 28 }}
                value={levels.includes(effort) ? effort : ''}
                onChange={(e) => setEffort(e.target.value)}
                aria-label="Effort"
                data-testid="spawn-effort"
              >
                <option value="">effort: default</option>
                {levels.map((l) => (
                  <option key={l} value={l}>
                    effort: {l}
                  </option>
                ))}
              </select>
            )}
            {provider === req.provider && <span className="t3 xs">suggested by {parent}</span>}
          </div>
        </div>
        <div className="field" style={phone ? { gridTemplateColumns: '1fr' } : undefined}>
          <span className="lbl t2 sm" style={{ paddingTop: 5 }}>
            Task
          </span>
          <textarea
            className="in ta"
            value={task}
            rows={phone ? 4 : 3}
            onChange={(e) => setTask(e.target.value)}
            aria-label="Task"
            data-testid="spawn-task"
          />
        </div>
        <div className="field" style={phone ? { gridTemplateColumns: '1fr' } : undefined}>
          <span className="lbl t2 sm" style={{ paddingTop: 3 }}>
            Workspace
          </span>
          <label className="row sm" style={{ cursor: 'pointer' }}>
            <button
              type="button"
              className={`chk${ownWorktree ? ' on' : ''}`}
              aria-pressed={ownWorktree}
              aria-label="Own worktree"
              onClick={() => setOwnWorktree((o) => !o)}
            />
            {ownWorktree ? 'Own worktree' : 'Same checkout as the parent'}
            {ownWorktree && (
              <span className="mono t3 ell">
                {req.worktreeBranch ?? 'wt/…'}
                {req.baseBranch ? ` ← ${req.baseBranch}` : ''}
              </span>
            )}
          </label>
        </div>
        {!kimi && !queued && (
          <div
            className="row"
            style={{ padding: 'var(--s2) var(--s3)', borderRadius: 'var(--r2)', background: 'var(--hover)' }}
          >
            <button
              type="button"
              className={`tog${autoDelegate ? ' on' : ''}`}
              aria-pressed={autoDelegate}
              aria-label="Auto-delegate for this session"
              onClick={toggleAuto}
            />
            <div>
              <div className="sm b">Auto-delegate for this session</div>
              <div className="t3 xs">
                Skip this card next time · max depth {maxDepth} · max {maxKids} running children
              </div>
            </div>
          </div>
        )}
        {noting && (
          <div className="row">
            <input
              className="in"
              style={{ flex: 1 }}
              placeholder="Why not? The agent sees this note."
              value={note}
              // biome-ignore lint/a11y/noAutofocus: opened by the user's click on "Deny with note…"
              autoFocus
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && respond(false, { note })}
            />
            <button type="button" className="btn" disabled={busy} onClick={() => respond(false, { note })}>
              Send deny
            </button>
          </div>
        )}
        <div className="acts">
          {queued ? (
            <span className="t2 sm">Waiting for a free slot…</span>
          ) : (
            <button
              type="button"
              className="btn pri"
              disabled={busy || !task.trim()}
              onClick={() => respond(true)}
              data-testid="spawn-start"
            >
              Start session
            </button>
          )}
          {kimi && !queued && (
            <button type="button" className="btn" onClick={() => pick.setOpen(true)}>
              Use another agent…
            </button>
          )}
          {!kimi && !noting && !queued && (
            <button type="button" className="btn ghost" onClick={() => setNoting(true)}>
              Deny with note…
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => respond(false)}
            data-testid="spawn-deny"
          >
            {queued ? 'Cancel' : 'Deny'}
          </button>
          <span className="sp" />
          <span className="t3 xs">{footer}</span>
        </div>
      </div>
    </div>
  );
}

/** Agent-written text, shown as quoted data (ARCHITECTURE §4.5). React escapes it; no markdown, no HTML. */
export function TaskQuote({ text, max }: { text: string; max?: number }) {
  const shown = max && text.length > max ? `${text.slice(0, max)}…` : text;
  return (
    <div
      className="in ta sm"
      style={{ whiteSpace: 'pre-wrap', minHeight: 0, wordBreak: 'break-word' }}
      data-untrusted="true"
    >
      {shown}
    </div>
  );
}

/** All open spawn cards of one parent session, for the bottom of its chat. */
export function SpawnCards({ requests, phone }: { requests: SpawnRequest[]; phone?: boolean }) {
  return (
    <>
      {requests.map((r) => (
        <SpawnCard key={`${r.id}:${r.state}:${r.limitReached}`} req={r} phone={phone} />
      ))}
    </>
  );
}
