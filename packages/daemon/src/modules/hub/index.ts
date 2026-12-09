import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envVar, type SessionSummary } from '@aieditor/shared';
import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';
import type { HubLaunch } from '../agents/backend.ts';
import { worktreeServiceFor } from '../worktrees/index.ts';
import { createHubRoute, HUB_HTTP_PATH } from './http.ts';
import { effectiveLimits } from './policy.ts';
import { HubService } from './service.ts';
import { HubTokens } from './tokens.ts';

type HttpRoute = ReturnType<typeof createHubRoute>;

/**
 * The parts of DaemonContext the hub needs that other streams add (W5: `http` + `lifecycle`,
 * W6: `httpRoutes` + `onStop`). Read optionally so this module works with either shape.
 */
interface ContextPlumbing {
  http?: { addRoute(route: HttpRoute): void };
  httpRoutes?: HttpRoute[];
  lifecycle?: {
    onStart(fn: (info: { port: number; url: string }) => void): void;
    onStop(fn: () => unknown): void;
  };
  onStop?: Array<() => unknown>;
}

/** Absolute path of the shim entry (`shim.ts` in dev, `shim.js` when built). */
export const SHIM_PATH = (() => {
  const here = fileURLToPath(import.meta.url);
  return path.join(path.dirname(here), `shim${path.extname(here)}`);
})();

export interface HubRuntime {
  service: HubService;
  tokens: HubTokens;
  route: HttpRoute;
  /** Set once the daemon listens; until then sessions get no hub. */
  setPort(port: number): void;
  launchFor(session: SessionSummary): HubLaunch | null;
}

/** Env var that carries a session's hub token to the shim (never argv: `ps` shows argv). */
export const HUB_TOKEN_ENV = envVar('HUB_TOKEN');

const runtimes = new WeakMap<DaemonContext, HubRuntime>();
export const hubRuntimeFor = (ctx: DaemonContext) => runtimes.get(ctx);

/**
 * Hub MCP server given to every session (D23–D25): list/read sessions in the same repo, spawn
 * (approval enforced HERE, D24/D33), send_message, wait, report_to_parent. Agent-to-agent text is
 * untrusted. Owner: W4.
 */
export function registerHub(router: Router, ctx: DaemonContext): HubRuntime {
  const log = ctx.log.child('hub');
  const worktrees = worktreeServiceFor(ctx);
  const tokens = new HubTokens();
  const service = new HubService({
    sessions: ctx.sessions,
    bus: ctx.bus,
    log,
    limits: () => effectiveLimits(ctx.settings.get().hub),
    worktrees,
  });
  const route = createHubRoute({ hub: service, tokens, log });
  let port: number | null = ctx.config.port || null;

  const launchFor = (session: SessionSummary): HubLaunch | null => {
    if (!port) return null;
    // Codex sub-agents never reach the hub (codex-acp #761): accepted (ARCHITECTURE §4.4).
    if (session.origin === 'subagent') return null;
    const token = tokens.issue(session.id);
    return {
      command: process.execPath,
      args: [
        SHIM_PATH,
        'hub-shim',
        '--session',
        session.id,
        '--url',
        `http://127.0.0.1:${port}${HUB_HTTP_PATH}`,
        '--token-env',
        HUB_TOKEN_ENV,
      ],
      env: {
        [HUB_TOKEN_ENV]: token,
        // Inside the packaged app execPath is Electron; this makes it behave as plain Node.
        ELECTRON_RUN_AS_NODE: '1',
      },
    };
  };
  ctx.sessions.setHubLauncher(launchFor);
  ctx.bus.onAny((topic, data) => {
    if (topic === 'session.removed') tokens.revoke((data as { sessionId: string }).sessionId);
  });

  const plumbing = ctx as DaemonContext & ContextPlumbing;
  if (plumbing.http) plumbing.http.addRoute(route);
  else if (plumbing.httpRoutes) plumbing.httpRoutes.push(route);
  else log.warn('no HTTP route hook on DaemonContext: hub endpoint not mounted');
  plumbing.lifecycle?.onStart(({ port: p }) => {
    port = p;
  });
  const stop = () => service.dispose();
  if (plumbing.lifecycle) plumbing.lifecycle.onStop(stop);
  else plumbing.onStop?.push(stop);

  router.register('hub.spawn.list', () => service.listRequests());
  router.register('hub.spawn.respond', async ({ requestId, ...answer }, caller) => {
    await service.respond(requestId, answer, caller.role);
    return null;
  });
  router.register('hub.autoDelegate.set', ({ sessionId, enabled }) =>
    service.setAutoDelegate(sessionId, enabled),
  );
  router.register('hub.handoff', ({ sessionId, ...opts }) => service.handoff(sessionId, opts));

  const rt: HubRuntime = {
    service,
    tokens,
    route,
    setPort: (p) => {
      port = p;
    },
    launchFor,
  };
  runtimes.set(ctx, rt);
  return rt;
}
