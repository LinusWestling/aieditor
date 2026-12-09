import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';

/** Commit box under the file list (cr-diff). ⌘⏎ commits. "Commit & push" pushes right after. */
export function CommitBar({
  stagedCount,
  busy,
  onCommit,
}: {
  stagedCount: number;
  busy: boolean;
  onCommit: (message: string, push: boolean) => Promise<boolean>;
}) {
  const [msg, setMsg] = useState('');
  const can = stagedCount > 0 && msg.trim().length > 0 && !busy;
  const go = async (push: boolean) => {
    if (!can) return;
    if (await onCommit(msg.trim(), push)) setMsg('');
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
          placeholder={stagedCount ? 'Commit message' : 'Stage changes to commit'}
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
      <div className="row" style={{ flexWrap: 'wrap', rowGap: 'var(--s2)' }}>
        <span className="t3 xs">{stagedCount ? `${stagedCount} staged` : ''}</span>
        <span className="sp" />
        <button
          type="button"
          className={`btn sm${can ? '' : ' dis'}`}
          disabled={!can}
          onClick={() => go(true)}
        >
          Commit &amp; push
        </button>
        <button
          type="button"
          data-testid="commit-btn"
          className={`btn sm pri${can ? '' : ' dis'}`}
          disabled={!can}
          onClick={() => go(false)}
        >
          <Icon name="commit" size="s" />
          Commit
        </button>
      </div>
    </div>
  );
}
