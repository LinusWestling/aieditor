import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PROTOCOL_VERSION, type ProviderUsage, type SessionSummary } from '@aieditor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { type RunningDaemon, startDaemon } from '../src/daemon.ts';
import { stopUsage } from '../src/modules/usage/index.ts';
import { tempDir } from './helpers.ts';

const TOKEN = 'usage-test-token';

/** Minimal desktop RPC client; events are collected separately from responses. */
async function connect(url: string) {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`);
  const pending = new Map<number, (f: Record<string, unknown>) => void>();
  const events: Array<{ topic: string; data: unknown }> = [];
  let welcomed: () => void = () => {};
  const welcome = new Promise<void>((resolve) => {
    welcomed = resolve;
  });
  ws.on('message', (raw) => {
    const f = JSON.parse(raw.toString());
    if (f.type === 'welcome') welcomed();
    else if (f.type === 'event') events.push(f);
    else if (f.type === 'res') pending.get(f.id)?.(f);
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, token: TOKEN }));
  // Requests sent before the handshake completes are not answered.
  await welcome;
  let id = 0;
  const call = (method: string, params: unknown = {}) =>
    new Promise<Record<string, unknown>>((resolve) => {
      id += 1;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ type: 'req', id, method, params }));
    });
  return { ws, call, events };
}

async function until<T>(fn: () => T | undefined, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('usage over the daemon WebSocket', () => {
  let d: RunningDaemon;
  let dataDir: string;

  beforeAll(async () => {
    dataDir = await tempDir();
    d = await startDaemon({
      host: '127.0.0.1',
      port: 0,
      desktopToken: TOKEN,
      dataDir,
      uiDir: null,
      dev: false,
      allowedOrigins: [],
      version: '0.0.0-test',
      quiet: true,
    });
  });
  afterAll(async () => {
    stopUsage();
    await d.stop();
    await rm(dataDir, { recursive: true, force: true });
  });

  it('snapshot lists four providers as n/a, then a status-line drop file shows up once its session exists', async () => {
    const c = await connect(d.url);
    await c.call('events.subscribe', { topics: ['usage.updated'] });
    const snap = await c.call('usage.snapshot');
    expect(snap.ok).toBe(true);
    const list = snap.result as ProviderUsage[];
    expect(list.map((u) => [u.provider, u.available])).toEqual([
      ['claude', false],
      ['codex', false],
      ['gemini', false],
      ['kimi', false],
    ]);

    // Session created through the registry; the file arrives as the shim would write it.
    // The live registry needs a real CLI to create a session; the usage store only asks `get(id)`.
    const s = {
      id: 'usage-test-session',
      provider: 'claude',
      backend: 'claude-native',
    } as unknown as SessionSummary;
    const realGet = d.ctx.sessions.get.bind(d.ctx.sessions);
    d.ctx.sessions.get = (id: string) => (id === s.id ? s : realGet(id));
    d.ctx.bus.emit('session.created', s);
    const dir = path.join(dataDir, 'usage', 'claude');
    await mkdir(dir, { recursive: true });
    const resets = Math.floor(Date.now() / 1000) + 3600;
    await writeFile(
      path.join(dir, `${s.id}.json`),
      JSON.stringify({
        rate_limits: { five_hour: { used_percentage: 55, resets_at: resets } },
        context_window: { total_input_tokens: 1000, context_window_size: 200000 },
      }),
    );

    const ev = await until(() =>
      c.events.map((e) => e.data as ProviderUsage).find((u) => u.provider === 'claude' && u.available),
    );
    expect(ev.windows[0]).toMatchObject({ id: 'session', usedPct: 55 });
    expect(ev.bySession?.[s.id]?.context).toEqual({ usedTokens: 1000, limitTokens: 200000 });

    const refreshed = await c.call('usage.refresh', { provider: 'claude' });
    expect((refreshed.result as ProviderUsage[]).find((u) => u.provider === 'claude')?.source).toBe(
      'claude-statusline',
    );
    c.ws.close();
  });
});
