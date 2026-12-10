import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parsePorcelainV2, readStatus } from '../src/modules/git/status.ts';
import { emptyRepo } from './support/git.ts';

describe('parsePorcelainV2', () => {
  it('parses branch headers, renames, conflicts and untracked files', () => {
    const raw = [
      '# branch.oid 9f2c1ab0000000000000000000000000000000000',
      '# branch.head feat/tide chart',
      '# branch.upstream origin/feat/tide',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 aaa bbb src/a file.ts',
      '1 A. N... 000000 100644 100644 000 ccc src/new.ts',
      '2 R. N... 100644 100644 100644 ddd eee R100 src/renamed.ts',
      'src/old.ts',
      'u UU N... 100644 100644 100644 100644 f1 f2 f3 src/conflict.ts',
      '? notes.md',
      '! dist/out.js',
      '',
    ].join('\0');
    const s = parsePorcelainV2(raw, 'r1', 'T');
    expect(s.branch).toEqual({
      branch: 'feat/tide chart',
      oid: '9f2c1ab0000000000000000000000000000000000',
      upstream: 'origin/feat/tide',
      ahead: 2,
      behind: 1,
    });
    expect(s.entries.map((e) => e.path)).toEqual([
      'src/a file.ts',
      'src/new.ts',
      'src/renamed.ts',
      'src/conflict.ts',
      'notes.md',
    ]);
    expect(s.entries[0]).toMatchObject({ index: 'unmodified', worktree: 'modified' });
    expect(s.entries[2]).toMatchObject({ index: 'renamed', origPath: 'src/old.ts' });
    expect(s.entries[3]).toMatchObject({ index: 'conflicted', conflict: 'both-modified' });
    expect(s.counts).toEqual({ staged: 2, unstaged: 1, untracked: 1, conflicted: 1 });
    expect(s.clean).toBe(false);
  });

  it('handles an initial commit-less repo and detached HEAD', () => {
    const s = parsePorcelainV2('# branch.oid (initial)\0# branch.head (detached)\0', 'r', 'T');
    expect(s.branch.oid).toBeNull();
    expect(s.branch.branch).toBeNull();
    expect(s.clean).toBe(true);
  });
});

describe('readStatus against a real repo', () => {
  let cleanup: (() => Promise<void>) | undefined;
  afterEach(async () => cleanup?.());

  it('reports staged, unstaged and untracked changes', async () => {
    const repo = await emptyRepo();
    cleanup = repo.cleanup;
    await repo.write('a.txt', 'one\n');
    await repo.write('b.txt', 'two\n');
    repo.git('add', '.');
    repo.git('commit', '-qm', 'init');
    await repo.write('a.txt', 'one changed\n');
    await repo.write('c.txt', 'new\n');
    repo.git('add', 'c.txt');
    await repo.write('d.txt', 'untracked\n');
    repo.git('mv', 'b.txt', 'b2.txt');

    const s = await readStatus(repo.dir, 'x');
    expect(s.branch.branch).toBe('main');
    const byPath = Object.fromEntries(s.entries.map((e) => [e.path, e]));
    expect(byPath['a.txt']).toMatchObject({ index: 'unmodified', worktree: 'modified' });
    expect(byPath['c.txt']).toMatchObject({ index: 'added' });
    expect(byPath['b2.txt']).toMatchObject({ index: 'renamed', origPath: 'b.txt' });
    expect(byPath['d.txt']).toMatchObject({ index: 'untracked' });
    expect(s.counts).toEqual({ staged: 2, unstaged: 1, untracked: 1, conflicted: 0 });
  });

  it('flags an untracked nested repository (no commits in the outer repo)', async () => {
    const outer = await emptyRepo();
    cleanup = outer.cleanup;
    await mkdir(join(outer.dir, 'app'));
    await mkdir(join(outer.dir, 'plain'));
    execFileSync('git', ['init', '-q'], { cwd: join(outer.dir, 'app') });
    await outer.write('plain/x.txt', 'x\n');
    await outer.write('plain/y.txt', 'y\n');
    const s = await readStatus(outer.dir, 'x');
    const byPath = Object.fromEntries(s.entries.map((e) => [e.path, e]));
    expect(byPath['app/']).toMatchObject({ index: 'untracked', nestedRepo: true });
    expect(byPath['plain/x.txt']?.nestedRepo).toBeUndefined();
    expect(s.branch.oid).toBeNull();
  });
});
