import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

export function registerSettings(router: Router, ctx: DaemonContext): void {
  router.register('settings.get', () => ctx.settings.get());
  router.register('settings.set', async ({ patch }) => {
    const next = await ctx.settings.patch(patch);
    ctx.bus.emit('settings.changed', next);
    return next;
  });
}
