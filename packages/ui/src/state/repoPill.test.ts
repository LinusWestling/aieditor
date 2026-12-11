import { describe, expect, it } from 'vitest';
import { ALL_REPOS, repoPill, START_SCOPE } from './repoPill.ts';

const repo = { label: 'fitzap', path: '/dev/fitzap' };

describe('START_SCOPE', () => {
  it('opens on all repositories, not on one', () => {
    expect(START_SCOPE).toBe('all');
  });
});

describe('repoPill', () => {
  it('is locked to All repos on the Agent tab, whatever repository the window is in', () => {
    expect(repoPill('agent', repo, false)).toMatchObject({ text: ALL_REPOS, locked: true });
    expect(repoPill('agent', null, true)).toMatchObject({ text: ALL_REPOS, locked: true });
  });
  it('is the repository switcher on Code review and Preview', () => {
    expect(repoPill('review', repo, false)).toEqual({ text: 'fitzap', locked: false, title: '/dev/fitzap' });
    expect(repoPill('preview', repo, false)).toMatchObject({ text: 'fitzap', locked: false });
  });
  it('asks for a repository when none is open, and stays blank while restoring', () => {
    expect(repoPill('review', null, false).text).toBe('Open a repository');
    expect(repoPill('review', null, true).text).toBe(' ');
  });
});
