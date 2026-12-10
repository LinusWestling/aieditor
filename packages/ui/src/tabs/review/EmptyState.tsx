import type { GitStatus } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
import { Empty } from '../../design/layout.tsx';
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
    <Empty
      tone="t2"
      icon="check"
      title="Working tree is clean"
      testId="review-empty"
      action={
        <>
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
        </>
      }
    >
      {sync}
      {status.lastFetchAt ? ` · fetched ${relTime(status.lastFetchAt)} ago` : ' · not fetched yet'}
    </Empty>
  );
}
