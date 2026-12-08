import type { GitStatus, GitStatusEntry } from '@aieditor/shared';
import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

const LETTER: Record<string, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};

function groups(s: GitStatus): Array<[string, GitStatusEntry[], 'index' | 'worktree']> {
  return [
    ['Conflicts', s.entries.filter((e) => e.index === 'conflicted'), 'index'],
    [
      'Staged',
      s.entries.filter((e) => !['unmodified', 'untracked', 'conflicted'].includes(e.index)),
      'index',
    ],
    [
      'Changes',
      s.entries.filter((e) => !['unmodified', 'untracked', 'conflicted'].includes(e.worktree)),
      'worktree',
    ],
    ['Untracked', s.entries.filter((e) => e.index === 'untracked'), 'index'],
  ];
}

/**
 * Code review tab (W1 owns this folder). Scaffold: live git status file list (cr-diff's left column)
 * and an empty diff pane. Diff viewer, hunk staging, commit bar, editor and git actions come in W1.
 */
export function ReviewTab({
  status,
  error,
  reload,
}: {
  status: GitStatus | undefined;
  error?: Error;
  reload: () => void;
}) {
  const { repo } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  if (!repo)
    return (
      <section className="panel grow" style={{ position: 'relative' }}>
        <div className="empty t3">Open a repository to review changes.</div>
      </section>
    );
  return (
    <>
      <aside className="panel side" data-testid="review-files">
        <div className="ph">
          <span className="cap">Files</span>
          <span className="sp" />
          <button type="button" className="btn icon sm ghost" title="Refresh status" onClick={reload}>
            <Icon name="refresh" size="s" />
          </button>
        </div>
        <div className="fill">
          <div className="scroll">
            <div className="list flist">
              {error && <div className="bad-t sm">{error.message}</div>}
              {status?.clean && (
                <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
                  Working tree clean
                </div>
              )}
              {status &&
                groups(status).map(([label, items, side]) =>
                  items.length === 0 ? null : (
                    <div key={label} className="stack" style={{ gap: 2 }}>
                      <div className="cap" style={{ padding: 'var(--s2) var(--s2) 2px' }}>
                        {label} · {items.length}
                      </div>
                      {items.map((e) => {
                        const st = side === 'index' ? e.index : e.worktree;
                        const letter = LETTER[st] ?? '?';
                        return (
                          <div
                            key={`${label}:${e.path}`}
                            className={`frow${sel === e.path ? ' on' : ''}`}
                            onClick={() => setSel(e.path)}
                            title={e.origPath ? `${e.origPath} → ${e.path}` : e.path}
                          >
                            <span className={`gst ${letter}`}>{letter}</span>
                            <span className="mono sm ell">{e.path}</span>
                          </div>
                        );
                      })}
                    </div>
                  ),
                )}
            </div>
          </div>
        </div>
      </aside>
      <section className="panel grow" style={{ position: 'relative' }} data-testid="review-tab">
        <div className="ph">
          <span className="ttl mono">{sel ?? 'No file selected'}</span>
          <span className="sp" />
          {status && (
            <span className="t3 xs">
              {status.counts.staged} staged · {status.counts.unstaged} changed · {status.counts.untracked}{' '}
              untracked
            </span>
          )}
        </div>
        <div className="fill">
          <div className="empty t3 sm">Diff view arrives with workstream W1.</div>
        </div>
      </section>
    </>
  );
}
