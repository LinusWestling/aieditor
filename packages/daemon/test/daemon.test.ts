import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { type GitStatus, PROTOCOL_VERSION, type RepoInfo } from '@aieditor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { resolveInside } from '../src/core/paths.ts';
import { type RunningDaemon, startDaemon } from '../src/daemon.ts';
import { tempDir, tempRepo } from './helpers.ts';

const TOKEN = 'test-desktop-token';

/** Minimal RPC client over the real WebSocket. */
async function connect(url: string, hello: Record<string, unknown>, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`, { headers });
  const frames: Array<Record<string, unknown>> = [];
  const waiters: Array<(f: Record<string, unknown>) => void> = [];
  ws.on('message', (raw) => {
    const f = JSON.parse(raw.toString());
    const w = waiters.shift();
    if (w) w(f);
    else frames.push(f);
  });
  const next = () =>
    new Promise<Record<string, unknown>>((resolve) => {
      const f = frames.shift();
      if (f) resolve(f);
      else waiters.push(resolve);
    });
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });
  ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, ...hello }));
  let id = 0;
  const call = async (method: string, params: unknown = {}) => {
    id += 1;
    ws.send(JSON.stringify({ type: 'req', id, method, params }));
    return next();
  };
  return { ws, next, call, closed };
}

describe('daemon over WebSocket', () => {
  let d: RunningDaemon;
  let dataDir: string;
  let repo: Awaited<ReturnType<typeof tempRepo>>;

  beforeAll(async () => {
    dataDir = await tempDir();
    repo = await tempRepo();
    await repo.write('README.md', '# hi\n');
    repo.git('add', '.');
    repo.git('commit', '-qm', 'init');
    await repo.write('README.md', '# hi there\n');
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
    await d.stop();
    await repo.cleanup();
    await rm(dataDir, { recursive: true, force: true });
  });

  it('answers health without auth', async () => {
    const r = await fetch(`${d.url}/api/health`);
    expect(await r.json()).toMatchObject({ ok: true, protocol: PROTOCOL_VERSION });
  });

  it('rejects a wrong token', async () => {
    const c = await connect(d.url, { token: 'nope' });
    expect(await c.closed).toBe(4401);
  });

  it('rejects a cross-site Origin before the handshake', async () => {
    await expect(connect(d.url, { token: TOKEN }, { origin: 'https://evil.example' })).rejects.toThrow('403');
  });

  it('opens a repo and reads git status', async () => {
    const c = await connect(d.url, { token: TOKEN });
    const welcome = await c.next();
    expect(welcome).toMatchObject({ type: 'welcome', role: 'desktop' });

    const opened = await c.call('repo.open', { path: repo.dir });
    expect(opened.ok).toBe(true);
    const info = opened.result as RepoInfo;
    expect(info.head.branch).toBe('main');

    const st = await c.call('git.status', { repoId: info.id });
    expect(st.ok).toBe(true);
    const status = st.result as GitStatus;
    expect(status.entries).toEqual([{ path: 'README.md', index: 'unmodified', worktree: 'modified' }]);

    const recent = await c.call('repo.recent');
    expect((recent.result as unknown[]).length).toBe(1);
    c.ws.close();
  });

  it('validates params and reports unimplemented methods', async () => {
    const c = await connect(d.url, { token: TOKEN });
    await c.next();
    expect(await c.call('git.status', { repoId: 5 })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
    expect(await c.call('git.status', { repoId: 'unknown' })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await c.call('git.nope')).toMatchObject({ ok: false, error: { code: 'not_found' } });
    // Any method whose module hasn't landed yet (W7 owns usage).
    expect(await c.call('usage.snapshot', {})).toMatchObject({
      ok: false,
      error: { code: 'not_implemented' },
    });
    expect(await c.call('hub.spawn.list', {})).toMatchObject({ ok: true, result: [] });
    expect(await c.call('repo.open', { path: dataDir })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    c.ws.close();
  });
});

describe('resolveInside', () => {
  it('confines paths to the repo', async () => {
    const root = await tempDir();
    await mkdir(path.join(root, 'src'));
    await expect(resolveInside(root, 'src/a.ts')).resolves.toBe(path.join(root, 'src/a.ts'));
    await expect(resolveInside(root, '../x')).rejects.toThrow('escapes');
    await expect(resolveInside(root, '/etc/passwd')).rejects.toThrow('relative');
    await rm(root, { recursive: true, force: true });
  });
});
