import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';
import { ClaudeNativeBackend } from '../agents/claude-native/backend.ts';
import { HookRouter } from '../agents/claude-native/hooks.ts';
import { launcherFor } from '../agents/launch.ts';
import { TerminalService } from './service.ts';

/**
 * PTY terminal drawer (D15, desktop only) and Claude native mode (D22). Owner: W3.
 * node-pty lives here and is shared with agents/claude-native, so this module also registers the
 * `claude-native` backend with the session registry and mounts its hook route.
 */
export function registerTerminal(router: Router, ctx: DaemonContext): void {
  const log = ctx.log.child('terminal');
  const terminals = new TerminalService(ctx.bus, log);
  const hooks = new HookRouter(ctx.log.child('hooks'));
  let baseUrl: string | null = null;
  ctx.onStart.push(({ url }) => {
    baseUrl = url;
  });
  ctx.httpRoutes.push(hooks.route);
  const launcher = launcherFor(ctx.settings);

  const native = new ClaudeNativeBackend({
    terminals,
    hooks,
    log: ctx.log.child('claude-native'),
    dataDir: ctx.config.dataDir,
    baseUrl: () => baseUrl,
    resolveLaunch: () => launcher('claude-native'),
    repoOf: (id) => ctx.sessions.get(id)?.repoId,
    onAttention: (a) => ctx.bus.emit('native.attention', a),
  });
  ctx.sessions.registerBackend(native);
  ctx.onStop.push(async () => {
    await native.stopAll();
    terminals.stopAll();
  });

  router.register('terminal.list', ({ repoId }) => terminals.list(repoId));
  router.register('terminal.open', async ({ repoId, cwd, cols, rows }) => {
    const repo = await ctx.repos.require(repoId);
    return terminals.openShell({ repoId, repoPath: repo.path, cwd, cols, rows });
  });
  router.register('terminal.write', ({ terminalId, data }) => {
    terminals.write(terminalId, data);
    return null;
  });
  router.register('terminal.resize', ({ terminalId, cols, rows }) => {
    terminals.resize(terminalId, cols, rows);
    return null;
  });
  router.register('terminal.close', ({ terminalId }) => {
    terminals.close(terminalId);
    return null;
  });
  router.register('native.attention', ({ sessionId }) => native.attention(sessionId));
  router.register('terminal.snapshot', ({ terminalId }) => terminals.snapshot(terminalId));
}
