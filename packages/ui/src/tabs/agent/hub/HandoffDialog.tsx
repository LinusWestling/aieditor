import {
  type AgentBackendInfo,
  APP_NAME,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { useState } from 'react';
import { useRpc } from '../../../api/hooks.ts';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { useApp } from '../../../state/app.tsx';

/**
 * ag-handoff: continue a paused (limit-hit) session with another provider. Never automatic (D35):
 * nothing starts until the user presses Start. The new session reads this chat via the hub's
 * read_session and gets the summary the user edited here. The paused session stays as it is.
 */
export function HandoffDialog({
  session,
  initialProvider,
  initialSummary,
  onClose,
  onStarted,
}: {
  session: SessionSummary;
  initialProvider?: ProviderId;
  initialSummary?: string;
  onClose: () => void;
  onStarted?: (s: SessionSummary) => void;
}) {
  const { api, toast } = useApp();
  const agents = useRpc('agents.list', {}).data ?? [];
  const others = (Object.keys(PROVIDERS) as ProviderId[]).filter((p) => p !== session.provider);
  const [provider, setProvider] = useState<ProviderId>(initialProvider ?? others[0] ?? 'claude');
  const [readChat, setReadChat] = useState(true);
  const [ownWorktree, setOwnWorktree] = useState(false);
  const [summary, setSummary] = useState(initialSummary ?? '');
  const [busy, setBusy] = useState(false);
  const info: AgentBackendInfo | undefined = agents.find((a) => a.provider === provider && a.installed);

  const start = async () => {
    setBusy(true);
    try {
      const s = await api.call('hub.handoff', {
        sessionId: session.id,
        provider,
        ...(info ? { backend: info.backend } : {}),
        summary,
        readChat,
        worktree: ownWorktree ? 'new' : 'same',
      });
      onStarted?.(s);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="veil" data-testid="handoff-dialog">
      <div className="modal" style={{ width: 580 }}>
        <div className="hd">
          <Avatar provider={session.provider} size="l" />
          <Icon name="cr" size="s" />
          <Avatar provider={provider} size="l" />
          <span className="ttl">
            Continue “{session.title}” with {PROVIDERS[provider].label}
          </span>
        </div>
        <div className="bd">
          <div className="field">
            <span className="lbl t2 sm" style={{ paddingTop: 5 }}>
              Agent
            </span>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {others.map((p) => (
                <button
                  type="button"
                  key={p}
                  className={`pill${p === provider ? '' : ' ghost'}`}
                  style={{ height: 28 }}
                  onClick={() => setProvider(p)}
                  aria-pressed={p === provider}
                >
                  <Avatar provider={p} size="s" />
                  {PROVIDERS[p].label}
                </button>
              ))}
              {info?.login.plan && <span className="t3 xs">{info.login.plan}</span>}
            </div>
          </div>
          <div className="field">
            <span className="lbl t2 sm" style={{ paddingTop: 3 }}>
              Context
            </span>
            <div className="stack" style={{ gap: 4 }}>
              <label className="row sm" style={{ cursor: 'pointer' }}>
                <button
                  type="button"
                  className={`chk${readChat ? ' on' : ''}`}
                  aria-pressed={readChat}
                  aria-label="Read this chat"
                  onClick={() => setReadChat((v) => !v)}
                />
                Let it read this chat first <span className="t3 xs">(read-only)</span>
              </label>
              <label className="row sm" style={{ cursor: 'pointer' }}>
                <button
                  type="button"
                  className={`chk${ownWorktree ? '' : ' on'}`}
                  aria-pressed={!ownWorktree}
                  aria-label="Same checkout"
                  onClick={() => setOwnWorktree((v) => !v)}
                />
                {session.state === 'running' || session.state === 'starting'
                  ? `Same checkout · ${PROVIDERS[session.provider].label} is still working here: stop it or untick for a worktree`
                  : session.state === 'waiting'
                    ? `Same checkout · ${PROVIDERS[session.provider].label} is paused, so no clash`
                    : `Same checkout · ${PROVIDERS[session.provider].label} is idle, so no clash`}
              </label>
            </div>
          </div>
          <div className="field">
            <span className="lbl t2 sm" style={{ paddingTop: 5 }}>
              Summary
            </span>
            <textarea
              className="in ta"
              rows={4}
              value={summary}
              placeholder="What should it finish? It also reads the chat."
              onChange={(e) => setSummary(e.target.value)}
              aria-label="Summary"
            />
          </div>
          <div className="t3 xs">
            Nothing starts until you press Start: {APP_NAME} never hands off on its own.{' '}
            {PROVIDERS[session.provider].label} keeps its own chat; nothing is merged or switched.
          </div>
        </div>
        <div className="ft">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={busy}
            onClick={start}
            data-testid="handoff-start"
          >
            Start {PROVIDERS[provider].label}
          </button>
        </div>
      </div>
    </div>
  );
}
