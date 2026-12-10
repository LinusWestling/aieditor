import type { EventTopic, SessionSummary } from '@aieditor/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { HubService, type HubWorktrees } from '../src/modules/hub/service.ts';
import { FakeSessionRegistry } from '../src/modules/sessions/registry.ts';

interface Rig {
  service: HubService;
  sessions: FakeSessionRegistry;
  events: Array<{ topic: EventTopic; data: unknown }>;
  session: (parentId?: string, autoDelegate?: boolean) => Promise<SessionSummary>;
}

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function rig(branchOf?: HubWorktrees['branchOf']): Promise<Rig> {
  const sessions = new FakeSessionRegistry();
  const bus = new EventBus();
  const events: Rig['events'] = [];
  bus.onAny((topic, data) => events.push({ topic, data }));
  const service = new HubService({
    sessions,
    bus,
    log: createLogger('test', true),
    limits: () => ({ maxDepth: 2, maxRunningChildren: 4, maxRunningTotal: 20 }),
    worktrees: {
      branchOf: branchOf ?? (async () => null),
      previewBranch: async () => 'wt/child',
      createForSession: async (fromCheckout) => ({
        path: fromCheckout,
        branch: 'wt/child',
        baseBranch: null,
      }),
      tag: async () => undefined,
      mainPathOf: async () => '/repo',
    },
  });
  cleanups.push(() => service.dispose());
  const session = (parentId?: string, autoDelegate = false) =>
    sessions.create({
      repoId: 'repo',
      cwd: '/repo',
      provider: 'codex',
      title: 'Test session',
      ...(parentId ? { parentId, origin: 'hub' as const } : {}),
      autoDelegate,
    });
  return { service, sessions, events, session };
}

async function until<T>(fn: () => T | undefined, ms = 1000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = fn();
    if (value !== undefined) return value;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('hub report waits', () => {
  it('only the parent wait consumes reports queued for the parent', async () => {
    const r = await rig();
    const parent = await r.session();
    const sibling = await r.session();
    const child = await r.session(parent.id);

    const siblingWait = r.service.callTool(sibling.id, 'wait', {
      session_id: child.id,
      timeout_s: 5,
    });
    const parentWait = r.service.callTool(parent.id, 'wait', {
      session_id: child.id,
      timeout_s: 5,
    });
    await r.service.callTool(child.id, 'report_to_parent', { text: 'finished report' });

    const [siblingResult, parentResult] = await Promise.all([siblingWait, parentWait]);
    expect(siblingResult).toMatchObject({ reports: [], finished: true });
    expect(parentResult).toMatchObject({ finished: true, timed_out: false });
    if (!('reports' in parentResult)) throw new Error('expected a session wait result');
    expect(parentResult.reports).toHaveLength(1);
    expect(parentResult.reports[0]).toContain('finished report');
  });

  it('an aborted parent wait leaves queued reports for the next wait', async () => {
    const r = await rig();
    const parent = await r.session();
    const child = await r.session(parent.id);
    r.sessions.setState(child.id, 'running');
    const abort = new AbortController();
    const waiting = r.service.callTool(
      parent.id,
      'wait',
      { session_id: child.id, timeout_s: 5 },
      abort.signal,
    );

    const reporting = r.service.callTool(child.id, 'report_to_parent', { text: 'keep this report' });
    abort.abort();
    await reporting;

    await expect(waiting).resolves.toMatchObject({ reports: [], timed_out: true });
    const next = await r.service.callTool(parent.id, 'wait', {
      session_id: child.id,
      timeout_s: 5,
    });
    if (!('reports' in next)) throw new Error('expected a session wait result');
    expect(next.reports).toHaveLength(1);
    expect(next.reports[0]).toContain('keep this report');
  });
});

describe('hub spawn resolution events', () => {
  it('emits hub.spawnResolved when an auto-approved spawn loses its parent before start', async () => {
    let requestBranch!: () => void;
    let releaseBranch!: () => void;
    const branchRequested = new Promise<void>((resolve) => {
      requestBranch = resolve;
    });
    const branch = new Promise<null>((resolve) => {
      releaseBranch = () => resolve(null);
    });
    const r = await rig(() => {
      requestBranch();
      return branch;
    });
    const parent = await r.session(undefined, true);

    const spawning = r.service.callTool(parent.id, 'spawn_session', {
      provider: 'claude',
      title: 'Child',
      task: 'Task',
      worktree: 'parent',
    });
    await branchRequested;
    r.sessions.sessions.delete(parent.id);
    releaseBranch();

    await expect(spawning).resolves.toMatchObject({
      status: 'denied',
      reason: 'parent session is gone',
    });
    expect(r.events).toContainEqual({
      topic: 'hub.spawnResolved',
      data: {
        requestId: expect.any(String),
        approved: false,
        by: 'auto-delegate',
        note: 'parent session is gone',
      },
    });
  });

  it('emits hub.spawnResolved when approval finds that the parent is gone', async () => {
    const r = await rig();
    const parent = await r.session();
    const spawning = r.service.callTool(parent.id, 'spawn_session', {
      provider: 'claude',
      title: 'Child',
      task: 'Task',
      worktree: 'parent',
    });
    const request = await until(() => r.service.listRequests()[0]);
    r.sessions.sessions.delete(parent.id);

    await expect(r.service.respond(request.id, { approve: true }, 'desktop')).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(spawning).resolves.toMatchObject({ status: 'denied' });
    expect(r.events).toContainEqual({
      topic: 'hub.spawnResolved',
      data: {
        requestId: request.id,
        approved: false,
        by: 'desktop',
        note: 'parent session is gone',
      },
    });
  });
});
