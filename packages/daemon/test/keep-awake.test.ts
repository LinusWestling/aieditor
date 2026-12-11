import { rm } from 'node:fs/promises';
import { envVar } from '@aieditor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type RunningDaemon, startDaemon } from '../src/daemon.ts';
import { SettingsStore } from '../src/modules/settings/store.ts';
import { TEST_TOKEN, testConfig } from './support/context.ts';
import { eventually } from './support/eventually.ts';
import { tempDir } from './support/tmp.ts';
import { rpcOnce } from './support/ws.ts';

describe('keep-awake signal to the host (D47)', () => {
  let d: RunningDaemon;
  let dataDir: string;
  const signals: boolean[] = [];
  const call = (method: string, params: unknown = {}) => rpcOnce(d.url, TEST_TOKEN, method, params);
  const state = async () => (await call('remote.status')).result.state as string;

  beforeAll(async () => {
    process.env[envVar('MOCK_REMOTE')] = '1';
    dataDir = await tempDir();
    // Remote access was on when the app last closed (or restarted for an update).
    const settings = new SettingsStore(dataDir);
    await settings.load();
    await settings.patch({ remote: { provider: 'tailscale' } });
    d = await startDaemon(testConfig(dataDir), { keepAwake: (on) => signals.push(on) });
  });
  afterAll(async () => {
    delete process.env[envVar('MOCK_REMOTE')];
    await d.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  it('asks once while the saved provider starts and runs, and releases on disable', async () => {
    await eventually(async () => (await state()) === 'on');
    expect(signals).toEqual([true]);
    await call('remote.disable');
    expect(signals).toEqual([true, false]);
  });

  it('releases when remote access fails to start', async () => {
    signals.length = 0;
    await call('remote.enable', { provider: 'cloudflare' }); // no hostname: the provider refuses
    await eventually(async () => (await state()) === 'error');
    expect(signals).toEqual([true, false]);
  });
});
