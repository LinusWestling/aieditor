// The sessions registry is the single publisher of `session.updated`: hub.autoDelegate.set goes
// through it and must not announce the change a second time.
import type { SessionSummary } from '@aieditor/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { configFromEnv } from '../src/core/config.ts';
import type { DaemonContext } from '../src/core/context.ts';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { Router } from '../src/core/router.ts';
import { registerHub } from '../src/modules/hub/index.ts';
import { LiveSessionRegistry } from '../src/modules/sessions/live.ts';
import { SettingsStore } from '../src/modules/settings/store.ts';
import { tempDir } from './support/tmp.ts';

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

describe('hub.autoDelegate.set', () => {
  it('publishes exactly one session.updated, from the registry', async () => {
    const dataDir = await tempDir();
    const log = createLogger('test', true);
    const bus = new EventBus();
    const settings = new SettingsStore(dataDir);
    await settings.load();
    const sessions = new LiveSessionRegistry({ dataDir, bus, log, settings, env: () => ({}) });
    await sessions.load();
    cleanups.push(() => sessions.stopAll());
    sessions.registerBackend({
      id: 'codex-acp',
      modes: [],
      probe: async () => ({
        backend: 'codex-acp',
        provider: 'codex',
        installed: true,
        login: { status: 'signed-in', method: null },
        modes: [],
        capabilities: { nestedSubagents: false, resume: false, list: false, fork: false, hub: true },
      }),
      start: async () => {
        throw new Error('not started in this test');
      },
    });
    const ctx = {
      config: { ...configFromEnv([], {}), dataDir, port: 0, quiet: true },
      bus,
      log,
      settings,
      sessions,
      httpRoutes: [],
      onStop: [],
      onStart: [],
    } as unknown as DaemonContext;
    const router = new Router(log);
    const rt = registerHub(router, ctx, { worktrees: undefined as never });
    cleanups.push(() => rt.service.dispose());

    const s = await sessions.create({ repoId: 'r', cwd: dataDir, provider: 'codex' });
    await sessions.waitFor(s.id, ['error'], { timeoutMs: 5_000 });
    const updates: SessionSummary[] = [];
    bus.onAny((topic, data) => {
      if (topic === 'session.updated' && (data as SessionSummary).id === s.id)
        updates.push(data as SessionSummary);
    });

    const r = await router.dispatch(
      'hub.autoDelegate.set',
      { sessionId: s.id, enabled: true },
      { role: 'desktop', clientId: 't' },
    );
    expect(r).toMatchObject({ ok: true, result: { id: s.id, autoDelegate: true } });
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ autoDelegate: true });
  });
});
