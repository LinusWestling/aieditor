// A paired phone client (the real ApiClient) against a real daemon that restarts on the same port.
import { afterAll, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { type RunningDaemon, startDaemon } from '../packages/daemon/src/daemon.ts';
import { TEST_TOKEN, testConfig } from '../packages/daemon/test/support/context.ts';
import { eventually } from '../packages/daemon/test/support/eventually.ts';
import { tempDir } from '../packages/daemon/test/support/tmp.ts';
import { rpcOnce } from '../packages/daemon/test/support/ws.ts';
import { ApiClient, DEVICE_TOKEN_KEY } from '../packages/ui/src/api/client.ts';

let daemon: RunningDaemon | undefined;
let phone: ApiClient | undefined;
afterAll(async () => {
  phone?.close();
  await daemon?.stop();
  vi.unstubAllGlobals();
});

it('reconnects after a daemon restart with the same pairing', async () => {
  const dataDir = await tempDir();
  daemon = await startDaemon(testConfig(dataDir));
  const { port, url } = daemon;

  const stored = new Map<string, string>();
  vi.stubGlobal('WebSocket', WebSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: `127.0.0.1:${port}` });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });

  const { result } = await rpcOnce(url, TEST_TOKEN, 'pairing.start', {});
  phone = new ApiClient(null);
  let pairingId = '';
  daemon.ctx.bus.onAny((topic, data) => {
    if (topic === 'pairing.pending') pairingId = (data as { pairingId: string }).pairingId;
  });
  const paired = phone.pair(result.code, 'iPhone', { onWords: () => {} });
  await eventually(() => pairingId !== '');
  await rpcOnce(url, TEST_TOKEN, 'pairing.confirm', { pairingId, accept: true });
  await paired;
  const token = stored.get(DEVICE_TOKEN_KEY);
  expect(token).toBeTruthy();

  await daemon.stop();
  await eventually(() => phone?.state !== 'open');
  daemon = await startDaemon(testConfig(dataDir, { port }));
  phone.retry();
  await eventually(() => phone?.state === 'open');
  expect((await phone.call('app.info', {})).role).toBe('device');
  expect(stored.get(DEVICE_TOKEN_KEY)).toBe(token);
});
