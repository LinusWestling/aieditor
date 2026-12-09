import { describe, expect, it } from 'vitest';
import { withIgnoreLine } from './gitignore.ts';

describe('withIgnoreLine', () => {
  it('creates and appends', () => {
    expect(withIgnoreLine('', 'app/')).toBe('app/\n');
    expect(withIgnoreLine('dist', 'app/')).toBe('dist\napp/\n');
    expect(withIgnoreLine('dist\n', 'app/')).toBe('dist\napp/\n');
  });
  it('is a no-op when already listed in any spelling', () => {
    expect(withIgnoreLine('app\n', 'app/')).toBeNull();
    expect(withIgnoreLine('/app/\n', 'app/')).toBeNull();
  });
});
