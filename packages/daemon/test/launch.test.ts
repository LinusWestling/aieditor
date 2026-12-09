import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { envVar } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { MockAgentsRefused, resolveLaunch, splitCommand } from '../src/modules/agents/launch.ts';
import { tempDir } from './helpers.ts';

const MOCK = { [envVar('MOCK_AGENTS')]: '1' };

describe('resolveLaunch: real CLIs', () => {
  it('finds the CLI on PATH and adds the research flags', async () => {
    const bin = await tempDir();
    for (const c of ['claude-agent-acp', 'kimi']) {
      writeFileSync(path.join(bin, c), '#!/bin/sh\n');
      chmodSync(path.join(bin, c), 0o755);
    }
    const env = { PATH: bin };
    expect(resolveLaunch('claude-acp', { env })).toMatchObject({
      command: path.join(bin, 'claude-agent-acp'),
      args: ['--hide-claude-auth'],
      mock: false,
      installed: true,
      source: 'path',
    });
    expect(resolveLaunch('kimi-acp', { env }).args).toEqual(['acp']);
    expect(resolveLaunch('antigravity-acp', { env })).toMatchObject({
      command: 'agy',
      args: ['acp'],
      installed: false,
      source: 'missing',
    });
    expect(resolveLaunch('gemini-cli-acp', { env }).args).toEqual(['--acp']);
  });

  it('uses the settings override (path with spaces, own args)', async () => {
    const dir = path.join(await tempDir(), 'my tools');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'kimi'), '');
    const r = resolveLaunch('kimi-acp', {
      env: { PATH: '' },
      commandOverride: `"${dir}/kimi" acp --verbose`,
    });
    expect(r).toMatchObject({
      command: path.join(dir, 'kimi'),
      args: ['acp', '--verbose'],
      source: 'settings',
    });
    expect(splitCommand(`'a b' c "d e"`)).toEqual(['a b', 'c', 'd e']);
  });
});

describe('resolveLaunch: mock agents', () => {
  it('maps every ACP backend to the mock persona and claude-native to claude-tui', () => {
    const r = resolveLaunch('codex-acp', { env: MOCK, packaged: false });
    expect(r.mock).toBe(true);
    expect(r.args.slice(-5)).toEqual(['acp', '--as', 'codex', '--backend', 'codex-acp']);
    expect(r.args).toContain('--conditions=development');
    expect(resolveLaunch('antigravity-acp', { env: MOCK, packaged: false }).args.slice(-4)).toEqual([
      '--as',
      'gemini',
      '--backend',
      'antigravity-acp',
    ]);
    expect(resolveLaunch('claude-native', { env: MOCK, packaged: false }).args.at(-1)).toBe('claude-tui');
  });

  it('is refused in a packaged build', () => {
    expect(() => resolveLaunch('kimi-acp', { env: MOCK, packaged: true })).toThrow(MockAgentsRefused);
    expect(() => resolveLaunch('kimi-acp', { env: { ...MOCK, [envVar('PACKAGED')]: '1' } })).toThrow(
      MockAgentsRefused,
    );
    expect(() =>
      resolveLaunch('kimi-acp', { env: MOCK, packaged: false, mockEntry: '/nope/cli.ts' }),
    ).toThrow(/not a dev checkout/);
  });

  it('the resolved command really starts an ACP agent', async () => {
    const r = resolveLaunch('kimi-acp', { env: { ...MOCK, MOCK_SPEED: '0' }, packaged: false });
    const child = spawn(r.command, r.args, {
      env: { ...process.env, ...r.env },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } })}\n`,
    );
    const line = await new Promise<string>((resolve) => child.stdout.once('data', (d) => resolve(String(d))));
    child.kill();
    const res = JSON.parse(line) as { result: { agentInfo: { name: string }; protocolVersion: number } };
    expect(res.result.protocolVersion).toBe(1);
    expect(res.result.agentInfo.name).toBe('kimi-code');
  });
});
