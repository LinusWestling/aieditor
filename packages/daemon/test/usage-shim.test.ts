import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeStatusLineSetting } from '../src/modules/usage/claude-statusline.ts';
import { ensureShim, STATUSLINE_SHIM_SOURCE } from '../src/modules/usage/statuslineShim.ts';
import { tempDir } from './support/tmp.ts';

const INPUT = JSON.stringify({
  session_id: 'ext',
  rate_limits: { five_hour: { used_percentage: 10, resets_at: 2_000_000_000 } },
});

let root: string;
let dataDir: string;
let home: string;
let configDir: string;
let project: string;

beforeEach(async () => {
  root = await tempDir();
  dataDir = path.join(root, 'data');
  home = path.join(root, 'home');
  configDir = path.join(root, 'claude-config');
  project = path.join(root, 'project');
  for (const d of [dataDir, home, configDir, path.join(project, '.claude')])
    await mkdir(d, { recursive: true });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** Run the shim exactly as Claude would: the setting's command through a shell, JSON on stdin, cwd = project. */
function runShim(input: string, onSpawn?: () => void) {
  const { command } = claudeStatusLineSetting({
    sessionId: 'sess-1',
    dataDir,
    cwd: project,
    node: process.execPath,
  });
  return new Promise<{ stdout: string; code: number | null; ms: number }>((resolve) => {
    const t = Date.now();
    const child = spawn(command, {
      shell: true,
      cwd: project,
      env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: configDir },
    });
    let stdout = '';
    child.stdout.on('data', (c) => {
      stdout += c;
    });
    child.on('close', (code) => resolve({ stdout, code, ms: Date.now() - t }));
    child.stdin.end(input);
    onSpawn?.();
  });
}

const hash = async (f: string) =>
  createHash('sha256')
    .update(await readFile(f))
    .digest('hex');
const dropFile = () => path.join(dataDir, 'usage', 'claude', 'sess-1.json');

describe('status-line shim', () => {
  it('is written to <dataDir>/usage/bin and matches the embedded source', async () => {
    const p = ensureShim(dataDir);
    expect(p).toBe(path.join(dataDir, 'usage', 'bin', 'usage-statusline.mjs'));
    expect(await readFile(p, 'utf8')).toBe(STATUSLINE_SHIM_SOURCE);
  });

  it('writes the drop file and relays the user statusLine, touching no user file', async () => {
    const userSettings = path.join(configDir, 'settings.json');
    await writeFile(
      userSettings,
      JSON.stringify({
        statusLine: { type: 'command', command: "cat >/dev/null; printf 'USERLINE'; exit 3" },
      }),
    );
    const before = await hash(userSettings);
    const r = await runShim(INPUT);
    expect(r.stdout).toBe('USERLINE');
    expect(r.code).toBe(3);
    expect(await readFile(dropFile(), 'utf8')).toBe(INPUT);
    expect((await stat(path.dirname(dropFile()))).mode & 0o777).toBe(0o700);
    expect(await hash(userSettings)).toBe(before);
    expect(existsSync(path.join(project, '.claude', 'settings.json'))).toBe(false);
  });

  it('project settings win over user settings', async () => {
    await writeFile(
      path.join(configDir, 'settings.json'),
      JSON.stringify({ statusLine: { type: 'command', command: "printf 'USER'" } }),
    );
    await writeFile(
      path.join(project, '.claude', 'settings.json'),
      JSON.stringify({ statusLine: { type: 'command', command: "printf 'PROJECT'" } }),
    );
    await writeFile(
      path.join(project, '.claude', 'settings.local.json'),
      JSON.stringify({ statusLine: { type: 'command', command: "printf 'LOCAL'" } }),
    );
    expect((await runShim(INPUT)).stdout).toBe('LOCAL');
  });

  it('no user statusLine ⇒ empty output, drop file still written', async () => {
    const r = await runShim(INPUT);
    expect(r.stdout).toBe('');
    expect(r.code).toBe(0);
    expect(await readFile(dropFile(), 'utf8')).toBe(INPUT);
  });

  it('a hanging user command times out without losing the drop file', async () => {
    await writeFile(
      path.join(configDir, 'settings.json'),
      JSON.stringify({ statusLine: { type: 'command', command: 'sleep 30' } }),
    );
    let seenWhileRunning = false;
    const r = await runShim(INPUT, () => {
      setTimeout(() => {
        seenWhileRunning = existsSync(dropFile());
      }, 2000);
    });
    expect(seenWhileRunning).toBe(true);
    expect(r.ms).toBeGreaterThanOrEqual(4900);
    expect(r.ms).toBeLessThan(9000);
    expect(r.stdout).toBe('');
    expect(await readFile(dropFile(), 'utf8')).toBe(INPUT);
  });
});
