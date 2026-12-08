import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

export function registerRepos(router: Router, ctx: DaemonContext): void {
  router.register('repo.recent', () => ctx.repos.recent());
  router.register('repo.open', async ({ path }) => {
    const info = await ctx.repos.open(path);
    ctx.bus.emit('repo.updated', info);
    return info;
  });
  router.register('repo.get', ({ repoId }) => ctx.repos.require(repoId));
  router.register('repo.forget', async ({ repoId }) => {
    await ctx.repos.forget(repoId);
    return null;
  });
}
