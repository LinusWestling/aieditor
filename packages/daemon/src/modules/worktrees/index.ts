import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';
import { WorktreeService } from './service.ts';

const services = new WeakMap<DaemonContext, WorktreeService>();

/**
 * One WorktreeService per daemon. The hub (same owner, W4) uses it for spawned sessions'
 * worktrees; nothing else should reach into this module.
 */
export function worktreeServiceFor(ctx: DaemonContext): WorktreeService {
  let s = services.get(ctx);
  if (!s) {
    s = new WorktreeService({
      repos: ctx.repos,
      dataDir: ctx.config.dataDir,
      worktreeRoot: () => ctx.settings.get().worktreeRoot,
      sessionTitle: (id) => ctx.sessions.get(id)?.title,
    });
    services.set(ctx, s);
  }
  return s;
}

/**
 * Git worktrees for parallel and hub-spawned sessions (D5). Default location: sibling folder
 * `../<repo>.wt/<branch>` (NOTES q12). Owner: W4. Merge-back uses W1's git methods from the UI
 * (git.stage + git.commit in the worktree, git.merge in the parent checkout).
 */
export function registerWorktrees(router: Router, ctx: DaemonContext): void {
  const wt = worktreeServiceFor(ctx);
  router.register('worktree.list', ({ repoId }) => wt.list(repoId));
  router.register('worktree.create', ({ repoId, branch, from }) => wt.create(repoId, branch, from));
  router.register('worktree.remove', async ({ repoId, path, force, deleteBranch }) => {
    const r = await wt.remove(repoId, path, force, deleteBranch);
    ctx.bus.emit('repo.updated', await ctx.repos.require(repoId));
    return r;
  });
  // `session.create` with `worktree: 'new'` (W2) asks us for a fresh worktree off the main checkout.
  ctx.sessions.setWorktreeCreator(async (repoId, hint) => {
    const main = await wt.mainPathOf(repoId);
    return (await wt.createForSession(main, hint)).path;
  });
}
