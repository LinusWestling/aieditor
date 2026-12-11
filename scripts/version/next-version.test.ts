import { describe, expect, it } from 'vitest';
import { nextVersion, suggested } from './next-version.mjs';

const tags = ['v0.1.0', 'v0.1.4', 'v0.1.10', 'v0.1.2', 'nightly', 'v0.2.0-beta.1'];

describe('next release version', () => {
  it('bumps the patch of the newest plain tag when the PR names none', () => {
    expect(nextVersion(tags, 'Fixes the hub.')).toEqual({ version: '0.1.11', from: 'patch' });
    expect(nextVersion([], undefined)).toEqual({ version: '0.0.1', from: 'patch' });
  });

  it('uses the version written in the PR description', () => {
    expect(nextVersion(tags, 'Big one.\n\nVersion: 0.2.0\n')).toEqual({ version: '0.2.0', from: 'pr' });
    expect(nextVersion(tags, '**Version:** `v1.0.0`')).toMatchObject({ version: '1.0.0' });
  });

  it('ignores a suggestion that is not newer, and an empty template line', () => {
    expect(nextVersion(tags, 'Version: 0.1.4')).toEqual({ version: '0.1.11', from: 'ignored-not-newer' });
    expect(suggested('Version: \n(leave empty for the next patch)')).toBeNull();
    expect(suggested('bump the version: 2.0.0 later')).toBeNull();
  });

  it('ignores a version whose parts are too large to count up', () => {
    expect(suggested('Version: 0.1.9007199254740992')).toBeNull();
    expect(nextVersion(tags, 'Version: 0.1.9007199254740991')).toEqual({ version: '0.1.11', from: 'patch' });
  });
});
