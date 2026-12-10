import { describe, expect, it } from 'vitest';
import { baseName, dirName } from './logic.ts';

describe('baseName', () => {
  it('takes the last segment', () => {
    expect(baseName('src/app/main.ts')).toBe('main.ts');
    expect(baseName('README.md')).toBe('README.md');
  });
  it('keeps the slash of a directory entry', () => {
    expect(baseName('packages/app/')).toBe('app/');
  });
  it('splits on either separator (Windows)', () => {
    expect(baseName('C:\\x\\b.png')).toBe('b.png');
    expect(baseName('src\\a.ts')).toBe('a.ts');
  });
});

describe('dirName', () => {
  it('is the parent folder, or . at the top', () => {
    expect(dirName('src/app/main.ts')).toBe('src/app');
    expect(dirName('README.md')).toBe('.');
    expect(dirName('packages/app/')).toBe('packages');
  });
});
