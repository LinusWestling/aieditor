import { realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PreviewItem, SessionSummary, ToolCall } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { registerPreview } from '../src/modules/preview/index.ts';
import { registerRepos } from '../src/modules/repos/index.ts';
import { testContext } from './support/context.ts';
import { newRepo } from './support/git.ts';

describe('agent outputs', () => {
  it("credits a relative path to the writing session's repo, not the most recently opened one", async () => {
    const a = await newRepo({ 'a.txt': 'a\n' });
    const b = await newRepo({ 'b.txt': 'b\n' });
    const { ctx, router, bus, sessions, call } = await testContext();
    registerRepos(router, ctx);
    registerPreview(router, ctx);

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
