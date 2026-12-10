import { describe, expect, it } from 'vitest';
import { agentEnv } from '../src/modules/agents/env.ts';
import { listCheckouts, parseWorktreePorcelain } from '../src/modules/worktrees/checkouts.ts';
import { tempDir } from './support/tmp.ts';

describe('agentEnv (session children and ACP probes)', () => {
  it('keeps defined vars and drops every CLAUDE* var, CLAUDECODE included', () => {
    expect(
      agentEnv({ PATH: '/bin', HOME: '/h', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: '/c', GONE: undefined }),
    ).toEqual({ PATH: '/bin', HOME: '/h' });
  });
});

describe('checkout listing', () => {
  it('parses main and linked checkouts with branch metadata', () => {
    const out = [
      'worktree /r',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree /r.wt/x',
      'HEAD def',
      'detached',
      'locked',
      '',
    ].join('\n');
    expect(parseWorktreePorcelain(out)).toEqual([
      { path: '/r', head: 'abc', branch: 'main', locked: false, bare: false, prunable: false },
      { path: '/r.wt/x', head: 'def', branch: null, locked: true, bare: false, prunable: false },
    ]);
  });

  it('rejects outside a repository so each caller picks its fallback', async () => {
    await expect(listCheckouts(await tempDir())).rejects.toThrow();
  });
});
