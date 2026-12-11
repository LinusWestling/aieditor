import type { RecentRepo, SessionSummary } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { busyRepoIds, draftRepoId, draftRepoItems } from './draftRepo.ts';

const r = (id: string, kind?: 'repo' | 'folder'): RecentRepo => ({
  id,
  path: `/dev/${id}`,
  name: id,
  lastOpenedAt: '2026-12-01',
  ...(kind ? { kind } : {}),
});
const repos = [r('folderA', 'folder'), r('b'), r('a', 'repo')];

describe('draftRepoItems', () => {
  it('lists repositories in recency order, folders last', () => {
    expect(draftRepoItems(repos).map((x) => x.id)).toEqual(['b', 'a', 'folderA']);
  });
});

describe('draftRepoId', () => {
  it('keeps the user’s pick while that repository is known', () => {
    expect(draftRepoId('a', 'b', repos)).toBe('a');
  });
  it('falls back to the window’s repository, then the most recent repository', () => {
    expect(draftRepoId('gone', 'b', repos)).toBe('b');
    expect(draftRepoId(null, undefined, repos)).toBe('b');
    expect(draftRepoId(null, undefined, [])).toBeUndefined();
  });
  it('viewing all repositories, starts empty unless the + of a repository picked one', () => {
    expect(draftRepoId(null, 'b', repos, 'all')).toBeUndefined();
    expect(draftRepoId('a', 'b', repos, 'all')).toBe('a');
    expect(draftRepoId('gone', 'b', repos, 'all')).toBeUndefined();
  });
  it('viewing all repositories with only one, starts in it', () => {
    expect(draftRepoId(null, undefined, [r('only')], 'all')).toBe('only');
  });
});

describe('busyRepoIds', () => {
  const s = (repoId: string, state: SessionSummary['state'], extra: Partial<SessionSummary> = {}) =>
    ({ id: `${repoId}-${state}`, repoId, state, origin: 'user', ...extra }) as SessionSummary;
  it('holds repositories with a working top-level session', () => {
    const busy = busyRepoIds([
      s('a', 'running'),
      s('b', 'idle'),
      s('c', 'running', { origin: 'subagent' }),
      s('d', 'waiting', { archived: true }),
      s('e', 'starting'),
    ]);
    expect([...busy].sort()).toEqual(['a', 'e']);
  });
});
