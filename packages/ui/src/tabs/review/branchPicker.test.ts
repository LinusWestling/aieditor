import type { GitBranch } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { aheadBehind, dirtyNote, pickerRows, validBranchName } from './branchPicker.ts';

const b = (name: string, o: Partial<GitBranch> = {}): GitBranch => ({
  name,
  remote: false,
  current: false,
  ...o,
});
const at = (d: string) => ({ oid: 'a', subject: 's', date: d });
const head = { branch: 'main', oid: null, upstream: null, ahead: 0, behind: 0 };

describe('dirtyNote', () => {
  it('pluralises and hides at zero', () => {
    expect(dirtyNote(0)).toBeNull();
    expect(dirtyNote(1)).toBe('Your 1 uncommitted change comes along');
    expect(dirtyNote(3)).toBe('Your 3 uncommitted changes come along');
  });
});

describe('pickerRows', () => {
  const all = [
    b('old', { lastCommit: at('2026-01-01T00:00:00Z') }),
    b('main', { current: true, lastCommit: at('2025-01-01T00:00:00Z') }),
    b('new', { lastCommit: at('2026-06-01T00:00:00Z') }),
    b('origin/new', { remote: true }),
    b('origin/feat', { remote: true }),
  ];
  it('lists everything for an empty query: current first, then newest', () => {
    const r = pickerRows(all, head, '');
    expect(r.local.map((x) => x.name)).toEqual(['main', 'new', 'old']);
    expect(r.remote.map((x) => x.name)).toEqual(['origin/feat']);
    expect(r.canCreate).toBe(false);
  });
  it('filters case-insensitively and offers create for a new name', () => {
    expect(pickerRows(all, head, 'OL').local.map((x) => x.name)).toEqual(['old']);
    expect(pickerRows(all, head, 'zzz').canCreate).toBe(true);
    expect(pickerRows(all, head, 'new').canCreate).toBe(false);
    expect(pickerRows(all, head, 'bad name').canCreate).toBe(false);
  });
  it('synthesises the current branch of an unborn repo', () => {
    const r = pickerRows([], head, '');
    expect(r.local).toEqual([{ name: 'main', remote: false, current: true }]);
  });
});

describe('helpers', () => {
  it('ahead/behind', () => {
    expect(aheadBehind({ ahead: 2, behind: 1 })).toBe('↑2 ↓1');
    expect(aheadBehind({ ahead: 0, behind: 3 })).toBe('↓3');
    expect(aheadBehind({})).toBe('');
  });
  it('names', () => {
    expect(validBranchName('feat/x')).toBe(true);
    expect(validBranchName('-x')).toBe(false);
    expect(validBranchName('a..b')).toBe(false);
  });
});
