import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ProviderUsage } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import type { ResolvedLaunch } from '../src/modules/agents/launch.ts';
import { registerUsage, stopUsage } from '../src/modules/usage/index.ts';
import { testContext } from './support/context.ts';
import { tempDir } from './support/tmp.ts';

const resets = Math.floor(Date.now() / 1000) + 3600;

/** Stand-ins for `codex app-server` and `kimi web --json`, with the shapes the real CLIs answered. */
const CODEX = `
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method } = JSON.parse(line);
  if (method === 'initialize') console.log(JSON.stringify({ id, result: {} }));
  if (method === 'account/rateLimits/read') console.log(JSON.stringify({ id, result: { rateLimits: {
    primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: ${resets} },
    secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: ${resets} },
  } } }));
});
`;
const KIMI = `
const server = require('node:http').createServer((req, res) => {
  if (req.url !== '/api/v1/oauth/usage' || req.headers.authorization !== 'Bearer t') return res.writeHead(401).end();
  res.end(JSON.stringify({ data: { kind: 'ok', quota: { usages: {
    limit5h: { usedRatio: 0, resetAt: new Date(${resets} * 1000).toISOString() },
    monthTotal: { usedRatio: 0.1243 },
  } } } }));
});
server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ origin: 'http://127.0.0.1:' + server.address().port, token: 't' })));
`;

describe('account limits for Codex and Kimi', () => {
  it('usage.refresh shows the windows each CLI reports', async () => {
    const dir = await tempDir();
    const script = async (name: string, source: string): Promise<ResolvedLaunch> => {
      const file = path.join(dir, `${name}.cjs`);
      await writeFile(file, source);
      return { command: process.execPath, args: [file], mock: false, installed: true, source: 'path' };
    };
    const launches = { codex: await script('codex', CODEX), kimi: await script('kimi', KIMI) };
    const t = await testContext();
    registerUsage(t.router, t.ctx, { accountLaunch: (p) => (p === 'minimax' ? null : launches[p]) });
    try {
      const res = await t.call('usage.refresh');
      expect(res.ok).toBe(true);
      const list = (res as { result: ProviderUsage[] }).result;
      const windows = (p: string) =>
        list.find((u) => u.provider === p)?.windows.map((w) => [w.label, w.usedPct]);
      expect(windows('codex')).toEqual([
        ['5-hour', 3],
        ['7-day', 16],
      ]);
      expect(windows('kimi')).toEqual([
        ['5-hour', 0],
        ['monthly', 12.4],
      ]);
    } finally {
      await stopUsage();
    }
  });
});
