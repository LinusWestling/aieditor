import type { DaemonContext } from '../../core/context.ts';
import { fail } from '../../core/errors.ts';
import type { Router } from '../../core/router.ts';
import { GitError } from './runner.ts';
import { readStatus } from './status.ts';

/**
 * Git module (workstream W1 owns everything in this folder).
 * Implemented in the scaffold: git.status. The rest answers not_implemented until W1 lands.
 */
export function registerGit(router: Router, ctx: DaemonContext): void {
  router.register('git.status', async ({ repoId }) => {
    const repo = await ctx.repos.require(repoId);
    try {
      return await readStatus(repo.path, repo.id);
    } catch (e) {
      if (e instanceof GitError) return fail('git_failed', e.message, { command: e.result.command });
      throw e;
    }
  });
}
