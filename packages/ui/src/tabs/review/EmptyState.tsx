import type { GitStatus } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
import { relTime } from './util.ts';

/** Nothing changed: say so and offer the next useful moves (cr-empty). */
export function EmptyState({
  status,
  onCompare,
  onHistory,
  onAgent,
}: {
  status: GitStatus;
  onCompare: () => void;
  onHistory: () => void;
  onAgent: () => void;
}) {
  const b = status.branch;
  const sync = !b.upstream
    ? `${b.branch ?? 'HEAD'} has no upstream yet`
    : b.ahead === 0 && b.behind === 0
      ? `${b.branch} matches ${b.upstream}`
      : `${b.branch} is ${[b.ahead ? `${b.ahead} ahead` : '', b.behind ? `${b.behind} behind` : ''].filter(Boolean).join(', ')} of ${b.upstream}`;
  return (
    <div className="empty" data-testid="review-empty">
      <div className="glyph">
        <Icon name="check" />
      </div>
      <div className="xl">Working tree is clean</div>
      <div className="t2 sm">
        {sync}
        {status.lastFetchAt ? ` · fetched ${relTime(status.lastFetchAt)} ago` : ' · not fetched yet'}
      </div>
      <div className="row" style={{ marginTop: 'var(--s2)' }}>
        <button type="button" className="btn" onClick={onCompare}>
          Compare with a branch
        </button>
        <button type="button" className="btn" onClick={onHistory}>
          <Icon name="history" size="s" />
          History
        </button>
        <button type="button" className="btn pri" onClick={onAgent}>
          Start an agent session
        </button>
      </div>
    </div>
  );
}
