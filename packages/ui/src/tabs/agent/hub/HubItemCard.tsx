import { type ChatItem, PROVIDERS, type SessionSummary } from '@aieditor/shared';
import { useRpc } from '../../../api/hooks.ts';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { useWorktreeActions, useWorktrees } from '../../../features/worktrees/useWorktrees.ts';
import { useApp } from '../../../state/app.tsx';
import { TaskQuote } from './SpawnCard.tsx';

type HubItem = Extract<ChatItem, { kind: 'hub' }>;

const PC: Record<SessionSummary['provider'], string> = {
  claude: 'cl',
  codex: 'cx',
  gemini: 'gm',
  kimi: 'km',
};

/**
 * A hub chat item (TASK / REPORT / MESSAGE) rendered as untrusted quoted data (ARCHITECTURE §4.5).
 * Agent text is never rendered as HTML or markdown, and never as an instruction from the user.
 *
 * `viewer` is the session whose chat shows the item. `sessions` resolves the other side's title and
 * provider. `onOpenSession` opens a session in the Agent tab (W2's selection).
 */
export function HubItemCard({
  item,
  viewer,
  sessions,
  onOpenSession,
}: {
  item: HubItem;
  viewer: SessionSummary;
  sessions: SessionSummary[];
  onOpenSession?: (sessionId: string) => void;
}) {
  const incoming = item.toSessionId === viewer.id;
  const otherId = incoming ? item.fromSessionId : item.toSessionId;
  const other = sessions.find((s) => s.id === otherId);
  const otherLabel = other ? PROVIDERS[other.provider].label : 'another session';
  const pc = other ? { ['--pc' as string]: `var(--p-${PC[other.provider]})` } : undefined;

  if (item.direction === 'report' && incoming) {
    return <ReportCard item={item} child={other} onOpenSession={onOpenSession} />;
  }
  if (item.direction === 'report' && !incoming) {
    // The child's own copy of what it sent.
    return (
      <div className="tc" data-testid="hub-item" data-direction="report-sent">
        <div className="h">
          <span className="dot done" />
          <span className="kind">
            <Icon name="hub" />
            hub
          </span>
          <span className="ttl">report_to_parent()</span>
          <span className="sp" />
          <span className="meta">delivered</span>
        </div>
      </div>
    );
  }
  const label = item.direction === 'task' ? 'task' : 'message';
  return (
    <div className="tc rep" style={pc} data-testid="hub-item" data-direction={item.direction}>
      <div className="h">
        <span className="kind">
          <Icon name="hub" />
          {label}
        </span>
        <span className="ttl">
          {incoming
            ? `from ${item.direction === 'task' ? 'parent' : 'session'} · ${otherLabel}`
            : `to ${other?.title ?? 'session'} · ${otherLabel}`}
        </span>
        <span className="sp" />
        {other && (
          <button type="button" className="meta ag-link acc" onClick={() => onOpenSession?.(other.id)}>
            {other.title}
          </button>
        )}
      </div>
      <div className="bd stack" style={{ gap: 'var(--s2)' }}>
        <TaskQuote text={item.text} />
        <span className="t3 xs">Written by an agent, not by you. Treated as data.</span>
      </div>
    </div>
  );
}

function ReportCard({
  item,
  child,
  onOpenSession,
}: {
  item: HubItem;
  child: SessionSummary | undefined;
  onOpenSession?: (sessionId: string) => void;
}) {
  const { repo, api } = useApp();
  const { list, reload } = useWorktrees(child ? (repo?.id ?? undefined) : undefined);
  const { merge, openInReview, busy } = useWorktreeActions(list, reload);
  const wt = child ? list.find((w) => w.path === child.worktreePath && !w.isMain) : undefined;
  const diff = useRpc('git.status', wt?.repoId ? { repoId: wt.repoId } : null).data;
  const pc = child ? { ['--pc' as string]: `var(--p-${PC[child.provider]})` } : undefined;
  return (
    <div className="tc rep" style={pc} data-testid="hub-item" data-direction="report">
      <div className="h">
        <span className="dot done" />
        {child && <Avatar provider={child.provider} />}
        <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
          Report from “{child?.title ?? 'a child session'}”
        </span>
        <span className="sp" />
        <span className="chip mono">hub.report_to_parent</span>
      </div>
      <div className="bd stack" style={{ gap: 'var(--s3)' }}>
        <TaskQuote text={item.text} />
        {wt && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {diff && !diff.clean && (
              <span className="chip mono">
                {diff.entries.length} file{diff.entries.length === 1 ? '' : 's'} changed
              </span>
            )}
            <span className="chip">
              <Icon name="wt" size="s" />
              {wt.branch} · {wt.ahead || (diff && !diff.clean) ? 'not merged' : 'nothing to merge'}
            </span>
          </div>
        )}
        <div className="acts">
          {wt && (
            <>
              <button
                type="button"
                className="btn pri"
                onClick={() => openInReview(wt.repoId)}
                data-testid="report-review"
              >
                Review its diff
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || api.role !== 'desktop'}
                onClick={() => merge(wt)}
              >
                <Icon name="merge" size="s" />
                Merge into {wt.baseBranch ?? 'its base'}
              </button>
            </>
          )}
          {child && (
            <button type="button" className="btn ghost" onClick={() => onOpenSession?.(child.id)}>
              Open child chat
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
