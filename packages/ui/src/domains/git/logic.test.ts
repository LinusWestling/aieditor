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
});

describe('dirName', () => {
  it('is the parent folder, or . at the top', () => {
    expect(dirName('src/app/main.ts')).toBe('src/app');
    expect(dirName('README.md')).toBe('.');
    expect(dirName('packages/app/')).toBe('packages');
  });
});
