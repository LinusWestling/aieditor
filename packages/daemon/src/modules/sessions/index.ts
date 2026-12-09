import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { BACKEND_PROVIDER } from '@aieditor/shared';
import type { DaemonContext } from '../../core/context.ts';
import { fail } from '../../core/errors.ts';
import type { Router } from '../../core/router.ts';
import { Signer } from '../../core/signing.ts';
import { AcpBackend } from '../agents/acp/backend.ts';
import { ACP_PROFILES } from '../agents/acp/profiles.ts';
import type { LaunchSpec } from '../agents/backend.ts';
import { launcherFor } from '../agents/launch.ts';
import { runGit } from '../git/runner.ts';
import { createImagesRoute, signedImageUrl } from './images.ts';
import { titleFrom } from './live.ts';

export interface SessionsModuleOptions {
  /** Tests inject their own launcher (a fixture ACP agent). */
  resolveLaunch?: (backend: keyof typeof ACP_PROFILES) => LaunchSpec | Promise<LaunchSpec>;
}

/** Linked worktrees of the repo at `repoPath` (git worktree list), as real paths. */
async function worktreePaths(repoPath: string): Promise<string[]> {
  const r = await runGit(repoPath, ['worktree', 'list', '--porcelain']);
  if (r.exitCode !== 0) return [];
  const out: string[] = [];
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('worktree ')) out.push(await realpath(line.slice(9)).catch(() => line.slice(9)));
  }
  return out;
}

/**
 * Sessions module (W2): ACP backends + agents.list, session.*, permission.* on top of
 * `ctx.sessions` (the live registry, modules/sessions/live.ts).
 */
export function registerSessions(router: Router, ctx: DaemonContext, opts: SessionsModuleOptions = {}): void {
  const reg = ctx.sessions;
  const resolveLaunch = opts.resolveLaunch ?? launcherFor(ctx.settings);
  for (const profile of Object.values(ACP_PROFILES)) {
    reg.registerBackend(
      new AcpBackend(profile, {
        resolveLaunch,
        log: ctx.log.child(profile.backend),
        appVersion: ctx.config.version,
      }),
    );
  }

  const signer = new Signer();
  ctx.httpRoutes.push(createImagesRoute(signer, ctx.config.dataDir));
  router.register('session.imageUrl', (p) => {
    if (!reg.get(p.sessionId)) fail('not_found', 'no such session');
    return signedImageUrl(signer, p.sessionId, p.imageId);
  });

  router.register('agents.list', (p) => reg.probeAll(p.refresh ?? false));
  router.register('session.list', (p) => reg.list(p.repoId ? { repoId: p.repoId } : {}));
  router.register('session.get', (p) => {
    const summary = reg.get(p.sessionId) ?? fail('not_found', 'no such session');
    return { summary, items: reg.items(p.sessionId) };
  });

  router.register('session.create', async (p) => {
    const repo = await ctx.repos.require(p.repoId);
    let cwd: string;
    if (p.worktree === 'main') cwd = repo.path;
    else if (p.worktree === 'new' && repo.kind === 'folder')
      return fail('not_a_repo', 'A folder has no worktrees: start the session in the folder itself');
    else if (p.worktree === 'new') cwd = await reg.createWorktree(p.repoId, titleFrom(p.title ?? p.prompt));
    else {
      const want = await realpath(path.resolve(p.worktree.path)).catch(() =>
        fail('not_found', 'no such worktree'),
      );
      const known = await worktreePaths(repo.path);
      if (!known.includes(want)) fail('forbidden', 'not a worktree of this repository');
      cwd = want;
    }
    return reg.create({
      repoId: p.repoId,
      cwd,
      provider: p.provider,
      ...(p.backend ? { backend: p.backend } : {}),
      ...(p.mode ? { mode: p.mode } : {}),
      ...(p.title ? { title: p.title } : {}),
      ...(p.model ? { model: p.model } : {}),
      ...(p.effort ? { effort: p.effort } : {}),
      ...(p.prompt ? { prompt: p.prompt } : {}),
    });
  });

  router.register('session.prompt', async (p, caller) => {
    await reg.prompt(p.sessionId, p.text, caller.role, p.images);
    return null;
  });
  router.register('session.cancel', async (p) => {
    await reg.cancel(p.sessionId);
    return null;
  });
  router.register('session.close', async (p) => {
    await reg.close(p.sessionId);
    return null;
  });
  router.register('session.retry', (p) => reg.retry(p.sessionId));
  router.register('session.archive', (p) => reg.archive(p.sessionId, p.archived));
  router.register('agents.models', (p) => reg.models(p.backend, p.refresh ?? false));
  // Switches that restart the CLI: `force` stops running sub-agents, `source` goes to the relaunch log.
  const relaunch = (method: string, p: { force?: boolean }, caller: { role: string }) => ({
    ...(p.force ? { force: true } : {}),
    source: { method, role: caller.role },
  });
  router.register('session.setEffort', (p, c) =>
    reg.setEffort(p.sessionId, p.effort, relaunch('session.setEffort', p, c)),
  );
  router.register('session.setModel', (p, c) =>
    reg.setModel(p.sessionId, p.model, relaunch('session.setModel', p, c)),
  );
  router.register('session.setMode', (p, c) =>
    reg.setMode(p.sessionId, p.mode, {
      ...(p.confirmYolo !== undefined ? { confirmYolo: p.confirmYolo } : {}),
      ...relaunch('session.setMode', p, c),
    }),
  );
  router.register('session.revertEdit', (p) => reg.revertEdit(p.sessionId, p.toolCallId));

  router.register('session.external.list', async (p) => {
    const repo = await ctx.repos.require(p.repoId);
    const backend = reg.backend(p.backend) ?? fail('unsupported', 'backend not available');
    if (!backend.listExternal) return [];
    return backend.listExternal(repo.path);
  });
  router.register('session.resume', async (p) => {
    const repo = await ctx.repos.require(p.repoId);
    const backend = reg.backend(p.backend) ?? fail('unsupported', 'backend not available');
    const past = (await backend.listExternal?.(repo.path).catch(() => [])) ?? [];
    const title = past.find((s) => s.externalId === p.externalId)?.title;
    return reg.create({
      repoId: p.repoId,
      cwd: repo.path,
      provider: BACKEND_PROVIDER[p.backend],
      backend: p.backend,
      resumeExternalId: p.externalId,
      title: title ?? 'Resumed CLI session',
    });
  });

  router.register('permission.list', (p) => reg.permissions(p.sessionId));
  router.register('permission.respond', async (p, caller) => {
    await reg.respondPermission(p.requestId, p.optionId, caller.role, p.note ?? false);
    return null;
  });
  router.register('session.unsent', async (p) => {
    await reg.unsent(p.sessionId, p.itemId, p.action);
    return null;
  });
}
