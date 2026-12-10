import type { GitOpResult, WorktreeInfo } from '@aieditor/shared';
import type { ApiClient } from '../../api/client.ts';

export interface MergeBackResult {
  /** The checkout the branch was merged into (its repo id): open Code review there next. */
  targetRepoId: string;
  merge: GitOpResult;
  committed: boolean;
}

/**
 * Merge a child worktree back into the branch it came from, with W1's git methods only:
 * 1. commit whatever the child left uncommitted in its worktree (git.stage + git.commit),
 * 2. git.merge the worktree branch in the checkout that has the base branch checked out.
 * Conflicts stay in that checkout for W1's conflict view (cr-merge / cr-conflict).
 */
export async function mergeBack(
  api: ApiClient,
  wt: WorktreeInfo,
  all: WorktreeInfo[],
): Promise<MergeBackResult> {
  if (!wt.repoId || !wt.branch) throw new Error('This worktree has no branch to merge.');
  const base = wt.baseBranch;
  if (!base) throw new Error('Unknown base branch: merge it from Code review instead.');
  const target = all.find((w) => w.branch === base && w.path !== wt.path);
  if (!target?.repoId) {
    throw new Error(`${base} isn't checked out anywhere. Check it out, then merge ${wt.branch}.`);
  }
  let committed = false;
  const status = await api.call('git.status', { repoId: wt.repoId });
  if (!status.clean) {
    const paths = [...new Set(status.entries.flatMap((e) => (e.origPath ? [e.path, e.origPath] : [e.path])))];
    const staged = await api.call('git.stage', { repoId: wt.repoId, paths });
    if (!staged.ok) throw new Error(staged.stderr || `${staged.command} failed`);
    const c = await api.call('git.commit', {
      repoId: wt.repoId,
      message: wt.sessionTitle ? `${wt.sessionTitle} (${wt.branch})` : `Work from ${wt.branch}`,
    });
    if (!c.ok) throw new Error(c.stderr || `${c.command} failed`);
    committed = true;
  }
  const merge = await api.call('git.merge', { repoId: target.repoId, ref: wt.branch });
  return { targetRepoId: target.repoId, merge, committed };
}
