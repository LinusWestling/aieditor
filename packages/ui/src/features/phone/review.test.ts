import type { GitOpResult, GitStatus } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { branchLine, dirOf, keyLine, newSha } from './review.ts';

const op = (stderr: string, stdout = ''): GitOpResult => ({ stderr, stdout }) as GitOpResult;

describe('phone review helpers', () => {
  it('picks the line worth showing from git output', () => {
    expect(keyLine(op(' ! [rejected] main -> main (fetch first)\nhint: x'))).toBe(
      '! [rejected] main -> main (fetch first)',
    );
    expect(keyLine(op('To origin\n   1a2b3c4..5d6e7f8  main -> main'))).toBe(
      '1a2b3c4..5d6e7f8  main -> main',
    );
    expect(newSha(op('   1a2b3c4..5d6e7f8  main -> main'))).toBe('5d6e7f8');
  });

  it('names the branch and its sync state', () => {
    const st = (branch: Partial<GitStatus['branch']>) => ({ branch }) as GitStatus;
    expect(branchLine(undefined)).toBe('');
    expect(branchLine(st({ branch: 'main', upstream: 'origin/main', ahead: 2, behind: 0 }))).toBe('main ↑2');
    expect(branchLine(st({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0 }))).toBe(
      'main · in sync',
    );
    expect(dirOf('src/a/b.ts')).toBe('src/a');
    expect(dirOf('b.ts')).toBe('root');
  });
});
