import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyEdit, insideCwd, OutsideCwdError } from './files.ts';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'mock-files-'));

describe('edits stay inside cwd', () => {
  it('refuses absolute paths, .. and symlinks that leave the checkout', () => {
    const cwd = tmp();
    const outside = tmp();
    writeFileSync(path.join(outside, 'secret.txt'), 'x');
    symlinkSync(outside, path.join(cwd, 'link'));
    expect(() => insideCwd(cwd, '/etc/passwd')).toThrow(OutsideCwdError);
    expect(() => insideCwd(cwd, '../x')).toThrow(OutsideCwdError);
    expect(() => insideCwd(cwd, 'a/../../x')).toThrow(OutsideCwdError);
    expect(() => insideCwd(cwd, 'link/secret.txt')).toThrow(OutsideCwdError);
    expect(() => applyEdit(cwd, 'link/new.txt', { content: 'x' })).toThrow(OutsideCwdError);
  });

  it('replaces the first match, creates files, appends when the text is gone', () => {
    const cwd = tmp();
    mkdirSync(path.join(cwd, 'src'));
    writeFileSync(path.join(cwd, 'src/a.ts'), 'one\ntwo\nthree\n');
    const r = applyEdit(cwd, 'src/a.ts', { find: 'two\n', replace: 'TWO\n2\n' });
    expect(r).toMatchObject({ additions: 2, deletions: 1, firstLine: 2 });
    expect(readFileSync(path.join(cwd, 'src/a.ts'), 'utf8')).toBe('one\nTWO\n2\nthree\n');
    applyEdit(cwd, 'src/a.ts', { find: 'two\n', replace: 'again\n' });
    expect(readFileSync(path.join(cwd, 'src/a.ts'), 'utf8')).toBe('one\nTWO\n2\nthree\nagain\n');
    const c = applyEdit(cwd, 'new/dir/b.md', { content: '# b\n' });
    expect(c.oldText).toBeNull();
  });
});
