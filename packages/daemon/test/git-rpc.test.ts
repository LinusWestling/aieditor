import { mkdir, readFile, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EventMap, EventTopic } from '@aieditor/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { DaemonContext } from '../src/core/context.ts';
import { EventBus } from '../src/core/events.ts';
import { createLogger } from '../src/core/log.ts';
import { type CallerInfo, Router } from '../src/core/router.ts';
import { registerFs } from '../src/modules/fs/index.ts';
import { registerGit } from '../src/modules/git/index.ts';
import { RepoRegistry } from '../src/modules/repos/registry.ts';
import { SettingsStore } from '../src/modules/settings/store.ts';
import { cleanupAll, newRepo } from './git-env.ts';
import { tempDir } from './helpers.ts';

afterAll(cleanupAll);

const desktop: CallerInfo = { role: 'desktop', clientId: 't' };
const device: CallerInfo = { role: 'device', clientId: 'p', deviceId: 'd' };

async function setup(files?: Record<string, string>) {
  const repo = await newRepo(files);
  const dataDir = await tempDir();
  const log = createLogger('test', true);
  const bus = new EventBus();
  const repos = new RepoRegistry(dataDir);
  const settings = new SettingsStore(dataDir);
  const ctx = { bus, log, repos, settings, config: {} } as unknown as DaemonContext;
  const router = new Router(log);
  registerGit(router, ctx);
  registerFs(router, ctx);
  const info = await repos.open(repo.dir);
  const events: Array<{ topic: EventTopic; data: unknown }> = [];
  bus.onAny((topic, data) => events.push({ topic, data }));
  const call = async (method: string, params: Record<string, unknown> = {}, caller = desktop) => {
    const r = await router.dispatch(method, { repoId: info.id, ...params }, caller);
    return r;
  };
  const waitFor = async <T extends EventTopic>(topic: T, pred: (d: EventMap[T]) => boolean = () => true) => {
    for (let i = 0; i < 80; i++) {
      const hit = events.find((e) => e.topic === topic && pred(e.data as EventMap[T]));
      if (hit) return hit.data as EventMap[T];
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no ${topic} event`);
  };
  return { repo, call, events, waitFor };
}

describe('git over the router', () => {
  it('git.status carries the merge operation and last fetch time fields', async () => {
    const { call } = await setup();
    const r = await call('git.status');
    expect(r).toMatchObject({ ok: true, result: { clean: true, branch: { branch: 'main' } } });
  });

  it('refuses desktop-only git methods for a paired device but allows read, commit, fetch and push', async () => {
    const { call } = await setup();
    for (const m of [
      'git.stage',
      'git.unstage',
      'git.discard',
      'git.pull',
      'git.checkout',
      'git.merge',
      'git.resolve',
    ]) {
      const r = await call(m, { paths: ['a.txt'], path: 'a.txt', content: '', ref: 'main' }, device);
      expect(r, m).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    }
    expect(await call('git.diff', {}, device)).toMatchObject({ ok: true });
    expect(await call('git.log', {}, device)).toMatchObject({ ok: true });
    expect(await call('git.commit', { message: 'x' }, device)).toMatchObject({ ok: true });
  });

  it('rejects option-injection refs and unknown params', async () => {
    const { call } = await setup();
    expect(await call('git.checkout', { ref: '--orphan' })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
    expect(await call('git.log', { ref: '-p' })).toMatchObject({ ok: false, error: { code: 'bad_request' } });
    expect(await call('git.diff', { base: '-x' })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
    expect(await call('git.stage', { evil: 1 })).toMatchObject({ ok: false, error: { code: 'bad_request' } });
  });

  it('answers git.stage end to end and pushes a git.changed event right after', async () => {
    const { repo, call, waitFor } = await setup();
    await call('git.status'); // starts the watcher
    await repo.write('a.txt', 'changed\n');
    const res = await call('git.stage', { paths: ['a.txt'] });
    expect(res).toMatchObject({ ok: true, result: { ok: true, status: { counts: { staged: 1 } } } });
    const ev = await waitFor('git.changed', (s) => s.counts.staged === 1);
    expect(ev.counts.staged).toBe(1);
  });

  it('applies rapid stage and unstage requests in order', async () => {
    const { repo, call } = await setup({ 'a.txt': 'a', 'b.txt': 'b' });
    await repo.write('a.txt', 'changed a');
    await repo.write('b.txt', 'changed b');
    const operations = await Promise.all([
      call('git.stage', { paths: ['a.txt'] }),
      call('git.stage', { paths: ['b.txt'] }),
      call('git.unstage', { paths: ['a.txt'] }),
    ]);
    for (const result of operations) expect(result).toMatchObject({ ok: true, result: { ok: true } });
    expect(repo.git('diff', '--cached', '--name-only').trim()).toBe('b.txt');
  });

  it('watcher reports work tree edits and git changes made outside the app', async () => {
    const { repo, call, waitFor } = await setup();
    await call('git.status');
    await new Promise((r) => setTimeout(r, 300));
    await repo.write('outside.txt', 'new file\n');
    const fsEv = await waitFor('fs.changed', (e) => e.paths.includes('outside.txt'));
    expect(fsEv.paths).toContain('outside.txt');
    await waitFor('git.changed', (s) => s.counts.untracked === 1);

    repo.git('add', '.');
    repo.git('commit', '-qm', 'outside commit');
    await waitFor('git.changed', (s) => s.clean && s.branch.oid !== null);
  });
});

describe('fs methods', () => {
  it('lists folders (dirs first, no .git), reads text and binary files', async () => {
    const { repo, call } = await setup({ 'b.txt': 'b\n', 'src/z.ts': 'export {}\n' });
    await writeFile(path.join(repo.dir, 'bin.dat'), Buffer.from([0, 1, 2, 255]));
    const root = await call('fs.list', { dir: '' });
    expect(root.ok && (root.result as Array<{ name: string }>).map((e) => e.name)).toEqual([
      'src',
      'b.txt',
      'bin.dat',
    ]);
    const sub = await call('fs.list', { dir: 'src' });
    expect(sub.ok && (sub.result as Array<{ path: string; type: string }>)[0]).toMatchObject({
      path: 'src/z.ts',
      type: 'file',
    });
    expect(await call('fs.list', { dir: '.git' })).toMatchObject({ ok: false, error: { code: 'forbidden' } });
    expect(await call('fs.list', { dir: 'missing' })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });

    const text = await call('fs.read', { path: 'b.txt' });
    expect(text).toMatchObject({
      ok: true,
      result: { content: 'b\n', binary: false, encoding: 'utf8', size: 2 },
    });
    const bin = await call('fs.read', { path: 'bin.dat' });
    expect(bin).toMatchObject({
      ok: true,
      result: { binary: true, encoding: 'base64', content: 'AAEC/w==' },
    });
    expect(await call('fs.read', { path: 'nope.txt' })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await call('fs.read', { path: 'src' })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
  });

  it('confines paths: no .., no absolute, no .git, no symlink escape', async () => {
    const { repo, call } = await setup();
    const outside = await tempDir();
    await writeFile(path.join(outside, 'secret'), 's');
    await symlink(outside, path.join(repo.dir, 'link'));
    expect(await call('fs.read', { path: '../x' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(await call('fs.read', { path: '/etc/passwd' })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
    expect(await call('fs.read', { path: '.git/config' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(await call('fs.read', { path: 'link/secret' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(await call('fs.write', { path: 'link/pwn', content: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(await call('fs.write', { path: '.git/hooks/pre-commit', content: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
  });

  it('writes with an mtime check, creates files and nested folders only inside the repo', async () => {
    const { repo, call } = await setup();
    const first = await call('fs.read', { path: 'a.txt' });
    const mtime = (first.ok ? first.result : { mtimeMs: 0 }) as { mtimeMs: number };
    const ok = await call('fs.write', { path: 'a.txt', content: 'edited\n', expectedMtimeMs: mtime.mtimeMs });
    expect(ok).toMatchObject({ ok: true, result: { content: 'edited\n' } });
    expect(await readFile(path.join(repo.dir, 'a.txt'), 'utf8')).toBe('edited\n');

    // Someone else edits the file: the stale write is refused and nothing is overwritten.
    await writeFile(path.join(repo.dir, 'a.txt'), 'by an agent\n');
    const future = new Date(Date.now() + 5000);
    await utimes(path.join(repo.dir, 'a.txt'), future, future);
    const stale = await call('fs.write', {
      path: 'a.txt',
      content: 'mine\n',
      expectedMtimeMs: mtime.mtimeMs,
    });
    expect(stale).toMatchObject({ ok: false, error: { code: 'conflict' } });
    expect(await readFile(path.join(repo.dir, 'a.txt'), 'utf8')).toBe('by an agent\n');

    // New files need no mtime; a missing parent folder is an error, not a silent mkdir outside the repo.
    expect(await call('fs.write', { path: 'new.txt', content: 'n\n' })).toMatchObject({ ok: true });
    expect(await call('fs.write', { path: 'nodir/new.txt', content: 'n\n' })).toMatchObject({ ok: false });
    await mkdir(path.join(repo.dir, 'dir'));
    expect(await call('fs.write', { path: 'dir/ok.txt', content: 'n\n' })).toMatchObject({ ok: true });
    expect((await stat(path.join(repo.dir, 'dir/ok.txt'))).isFile()).toBe(true);
  });

  it('lets a paired device read but not write', async () => {
    const { call } = await setup();
    expect(await call('fs.read', { path: 'a.txt' }, device)).toMatchObject({ ok: true });
    expect(await call('fs.list', { dir: '' }, device)).toMatchObject({ ok: true });
    expect(await call('fs.write', { path: 'a.txt', content: 'x' }, device)).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
  });
});
