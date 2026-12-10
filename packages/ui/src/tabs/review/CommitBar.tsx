import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { hint } from '../../state/desktop.ts';

export type CommitProgress = { push: boolean; phase: 'commit' | 'push' };

/** Commit box under the file list (cr-diff). ⌘⏎ commits. "Commit & push" pushes right after. */
export function CommitBar({
  stagedCount,
  busy,
  progress,
  onCommit,
}: {
  stagedCount: number;
  busy: boolean;
  progress?: CommitProgress | null;
  onCommit: (message: string, push: boolean) => Promise<boolean>;
}) {
  const [msg, setMsg] = useState('');
  const can = stagedCount > 0 && msg.trim().length > 0 && !busy && !progress;
  const progressLabel = progress?.phase === 'push' ? 'Pushing…' : progress ? 'Committing…' : undefined;
  const commitHelp =
    progressLabel ??
    (busy
      ? 'Waiting for the current Git operation'
      : stagedCount === 0
        ? 'Stage at least one change first'
        : 'Write a commit message first');
  const go = async (push: boolean) => {
    if (!can) return;
    if (await onCommit(msg.trim(), push)) setMsg((current) => (current === msg ? '' : current));
  };
  return (
    <div
      style={{
        flex: 'none',
        padding: 'var(--s3)',
        borderTop: '1px solid var(--line)',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--s2)',
      }}
    >
      <label className="in ta" style={{ minHeight: 56 }}>
        <textarea
          data-testid="commit-message"
          value={msg}
          placeholder={stagedCount ? `Commit message (${hint('⏎')})` : 'Stage changes to commit'}
          aria-label="Commit message"
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void go(false);
            }
          }}
          rows={2}
          style={{ all: 'unset', width: '100%', minHeight: 40, whiteSpace: 'pre-wrap' }}
        />
      </label>
      <span className="review-commit-status" role="status">
        {progressLabel}
      </span>
      <div
        className="row review-commit-actions"
        style={{ flexWrap: 'wrap', rowGap: 'var(--s2)', justifyContent: 'flex-end' }}
      >
        <span className="sp" />
        <button
          type="button"
          data-testid="commit-push-btn"
          className={`btn sm${can ? '' : ' dis'}`}
          disabled={!can}
          aria-busy={progress?.push === true}
          title={can ? 'Commit, then push' : commitHelp}
          onClick={() => go(true)}
        >
          {progress?.push ? progressLabel : 'Commit & push'}
        </button>
        <button
          type="button"
          data-testid="commit-btn"
          className={`btn sm pri${can ? '' : ' dis'}`}
          disabled={!can}
          aria-busy={progress?.push === false}
          title={can ? `Commit (${hint('⏎')})` : commitHelp}
          onClick={() => go(false)}
        >
          <Icon name="commit" size="s" />
          {progress?.push === false ? progressLabel : stagedCount > 0 ? `Commit ${stagedCount}` : 'Commit'}
        </button>
      </div>
    </div>
  );
}
