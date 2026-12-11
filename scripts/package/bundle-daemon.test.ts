import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { bundleDaemon } from './bundle-daemon.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'bundle-daemon-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('daemon bundle', () => {
  it('ships the standalone hub shim and Serve supervisor next to the daemon', async () => {
    const file = path.join(dir, 'daemon.mjs');
    await bundleDaemon({ outFile: file });
    const shim = path.join(dir, 'shim.mjs');
    expect(existsSync(shim)).toBe(true);
    // Runs on its own (not the daemon): without --url it explains its usage and exits.
    const r = spawnSync(process.execPath, [shim, 'hub-shim'], { encoding: 'utf8', timeout: 20_000 });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('hub-shim: needs --url');
    const supervisor = path.join(dir, 'serve-supervisor.mjs');
    const serve = spawnSync(process.execPath, [supervisor], { encoding: 'utf8', timeout: 20_000 });
    expect(serve.status).not.toBe(0);
    expect(serve.stderr).toContain('Serve supervisor needs a command');
  }, 120_000);
});
