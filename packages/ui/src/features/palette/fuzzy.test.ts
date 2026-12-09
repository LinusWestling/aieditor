import { describe, expect, it } from 'vitest';
import { fuzzy } from './fuzzy.ts';

describe('palette fuzzy', () => {
  it('matches characters in order and rejects others', () => {
    expect(fuzzy('pu', 'Git: Push feat/tide-chart')).toBeGreaterThan(0);
    expect(fuzzy('xz', 'Git: Push')).toBe(0);
    expect(fuzzy('hsup', 'Git: Push')).toBe(0);
  });
  it('ranks word starts above scattered matches', () => {
    expect(fuzzy('pu', 'Git: Push')).toBeGreaterThan(
      fuzzy('pu', 'Git: Pull origin (up)'.replace('Pull', 'Pall')),
    );
  });
  it('an empty query matches everything', () => {
    expect(fuzzy('', 'anything')).toBe(1);
  });
});
