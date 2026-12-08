import { type ApprovalMode, type GitStatus, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useState } from 'react';
import { isNotImplemented, useRpc } from '../../api/hooks.ts';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/**
 * Agent tab (W2 owns this folder). Scaffold = ag-empty: session tree + "What should we work on?"
 * with a composer wired to session.create. Chat, tool cards, approvals and the usage strip come in W2/W7.
 */
export function AgentTab({ status }: { status: GitStatus | undefined }) {
  const { api, repo, toast } = useApp();
  const sessions = useRpc('session.list', repo ? { repoId: repo.id } : null);
  const [text, setText] = useState('');
  const [provider, setProvider] = useState<ProviderId>('claude');
  const [mode] = useState<ApprovalMode>('accept-edits');

  const send = async () => {
    if (!repo || !text.trim()) return;
    try {
      await api.call('session.create', { repoId: repo.id, provider, mode, worktree: 'main', prompt: text });
      setText('');
    } catch (e) {
      toast(isNotImplemented(e) ? 'Agent sessions arrive with workstream W2' : (e as Error).message, 'error');
    }
  };

  const list = sessions.data ?? [];
  const summary = status
    ? `${repo?.name} · ${status.branch.branch ?? 'detached'} · ${status.clean ? 'clean' : `${status.entries.length} changed`}`
    : (repo?.name ?? 'No repository open');
  return (
    <>
      <aside className="panel side">
        <div className="ph">
          <span className="cap">Sessions</span>
          <span className="sp" />
          <button type="button" className="btn icon sm ghost" title="New session (⌘N)" onClick={send}>
            <Icon name="plus" />
          </button>
        </div>
        <div className="fill">
          {list.length === 0 ? (
            <div className="empty" style={{ gap: 6 }}>
              <span className="t3 sm">No sessions yet</span>
            </div>
          ) : (
            <div className="list">
              {list.map((s) => (
                <div key={s.id} className="ses">
                  <span className={`dot ${s.state === 'running' ? 'run' : 'done'}`} />
                  <Avatar provider={s.provider} />
                  <div className="tx">
                    <div className="tt">{s.title}</div>
                    <div className="st">{s.statusLine}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
      <section className="panel grow" style={{ position: 'relative' }} data-testid="agent-tab">
        <div className="empty" style={{ gap: 'var(--s5)' }}>
          <div className="glyph">
            <Icon name="agent" />
          </div>
          <div className="xxl">What should we work on?</div>
          <div className="t2" style={{ marginTop: -12 }} data-testid="repo-summary">
            {summary}
          </div>
          <div style={{ width: 'min(600px, 100%)', textAlign: 'left' }}>
            <div className="cmp">
              <textarea
                placeholder="Describe a task. Pick who does it below."
                value={text}
                rows={2}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <div className="ft">
                <span className="btn icon sm ghost" title="Attach file">
                  <Icon name="clip" size="s" />
                </span>
                <span className="chip" title="Approval mode (ag-mode)">
                  <Icon name="edit" size="s" />
                  Accept edits
                </span>
                <span className="sp" />
                <select
                  className="pill ghost sm"
                  aria-label="Agent"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as ProviderId)}
                >
                  {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => (
                    <option key={p} value={p}>
                      {PROVIDERS[p].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={`send${text.trim() ? '' : ' off'}`}
                  title="Send (⏎)"
                  onClick={send}
                  style={{ border: 0 }}
                >
                  <Icon name="send" size="s" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
