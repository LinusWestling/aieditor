import { mkdtempSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { editsOutside } from './policy.ts';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'mock-policy-'));
const edit = (p: string) => ({ type: 'edit' as const, path: p, find: '', replace: '' });

describe('editsOutside (both transports)', () => {
  it('flags absolute, .. and symlinked paths, not plain ones', () => {
    const cwd = tmp();
    symlinkSync(tmp(), path.join(cwd, 'link'));
    expect(editsOutside(cwd, edit('src/a.ts'))).toBe(false);
    expect(editsOutside(cwd, edit('/etc/hosts'))).toBe(true);
    expect(editsOutside(cwd, edit('../x'))).toBe(true);
    // The TUI used a path-prefix test before and missed this one.
    expect(editsOutside(cwd, edit('link/new.txt'))).toBe(true);
  });
});
