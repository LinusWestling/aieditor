import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PreviewItem, SessionSummary, ToolCall } from '@aieditor/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { DaemonContext } from '../src/core/context.ts';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { type CallerInfo, Router } from '../src/core/router.ts';
import { registerPreview } from '../src/modules/preview/index.ts';
import { registerRepos } from '../src/modules/repos/index.ts';
import { RepoRegistry } from '../src/modules/repos/registry.ts';
import { FakeSessionRegistry } from '../src/modules/sessions/registry.ts';
import { cleanupAll, newRepo } from './git-env.ts';
import { tempDir } from './helpers.ts';

afterAll(cleanupAll);

const desktop: CallerInfo = { role: 'desktop', clientId: 't' };

describe('agent outputs', () => {
  it("credits a relative path to the writing session's repo, not the most recently opened one", async () => {
    const a = await newRepo({ 'a.txt': 'a\n' });
    const b = await newRepo({ 'b.txt': 'b\n' });
    const dataDir = await tempDir();
    const log = createLogger('test', true);
    const bus = new EventBus();
    const repos = new RepoRegistry(dataDir);
    const sessions = new FakeSessionRegistry();
    const ctx = {
      bus,
      log,
      repos,
      sessions,
      config: { dataDir },
      httpRoutes: [],
    } as unknown as DaemonContext;
    const router = new Router(log);
    registerRepos(router, ctx);
    registerPreview(router, ctx);
    const call = async (method: string, params: Record<string, unknown> = {}) =>
      router.dispatch(method, params, desktop);

    const ra = ((await call('repo.open', { path: a.dir })) as { result: { id: string } }).result;
    // B is opened last, so it is the "most recent" repo; the session runs in A.
    const rb = ((await call('repo.open', { path: b.dir })) as { result: { id: string } }).result;
    const root = await realpath(a.dir);
    sessions.sessions.set('s1', {
      summary: { id: 's1', repoId: ra.id, worktreePath: root } as SessionSummary,
      items: [],
    });
    await writeFile(path.join(root, 'shot.png'), 'png');

    const seen = new Promise<PreviewItem>((res) =>
      bus.onAny((t, it) => t === 'preview.output' && res(it as PreviewItem)),
    );
    bus.emit('toolcall.updated', {
      id: 't1',
      sessionId: 's1',
      kind: 'edit',
      title: 'Write(shot.png)',
      status: 'completed',
      changes: [{ path: 'shot.png', additions: 1, deletions: 0, revertible: false }],
      startedAt: new Date().toISOString(),
    } satisfies ToolCall);
    expect(await seen).toMatchObject({ repoId: ra.id, path: 'shot.png', origin: 'agent-output' });

    const listA = (await call('preview.list', { repoId: ra.id })) as { result: PreviewItem[] };
    expect(listA.result.find((i) => i.path === 'shot.png')).toMatchObject({
      origin: 'agent-output',
      sessionId: 's1',
    });
    const listB = (await call('preview.list', { repoId: rb.id })) as { result: PreviewItem[] };
    expect(listB.result.some((i) => i.origin === 'agent-output')).toBe(false);
  });
});
