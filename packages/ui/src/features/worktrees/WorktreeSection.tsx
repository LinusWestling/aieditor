import type { RepoInfo } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
import { useWorktreeActions, useWorktrees, worktreeState } from './useWorktrees.ts';

/**
 * sh-switcher, worktree part: the current repo's checkouts. Picking one opens it in Code review
 * (cr-worktree); the main checkout goes back to the repo itself.
 */
export function WorktreeSection({ repo, onClose }: { repo: RepoInfo; onClose: () => void }) {
  const { list, error, reload } = useWorktrees(repo.id);
  const { openInReview } = useWorktreeActions(list, reload);
  if (error) return <div className="it bad-t xs">{error.message}</div>;
  if (list.length < 2) return null;
  const mainName =
    list
      .find((w) => w.isMain)
      ?.path.split(/[\\/]/)
      .pop() ?? repo.name;
  return (
    <>
      <div className="cap">Worktrees of {mainName}</div>
      {list.map((w) => {
        const st = worktreeState(w);
        const on = w.repoId === repo.id;
        return (
          <button
            type="button"
            key={w.path}
            className={`it${on ? ' on' : ''}`}
            data-testid="wt-row"
            onClick={() => {
              openInReview(w.repoId);
              onClose();
            }}
          >
            <Icon name="wt" size="s" />
            <span className="mono sm ell" style={{ minWidth: 0 }} title={w.branch ?? undefined}>
              {w.isMain ? 'main checkout' : (w.branch ?? 'detached')}
            </span>
            <span className="sp" />
            {w.isMain ? (
              <span className="t3 xs">{w.branch}</span>
            ) : (
              <>
                <span className={`dot ${st.dot}`} />
                <span className="t3 xs ell" style={{ maxWidth: 170, flexShrink: 0 }}>
                  {w.sessionTitle ? `${w.sessionTitle} · ` : ''}
                  {st.text}
                </span>
              </>
            )}
          </button>
        );
      })}
    </>
  );
}
