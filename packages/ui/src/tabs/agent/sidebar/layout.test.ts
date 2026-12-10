import { describe, expect, it } from 'vitest';
import { clampSide, parseCollapsed, parseSideWidth, SIDE_DEFAULT } from './layout.ts';

describe('sidebar width', () => {
  it('clamps the width', () => {
    expect([clampSide(100), clampSide(330), clampSide(900)]).toEqual([240, 330, 520]);
  });
});

describe('stored sidebar prefs', () => {
  it('reads folded parents, ignoring garbage', () => {
    expect([...parseCollapsed('["a",1,"b"]')]).toEqual(['a', 'b']);
    expect(parseCollapsed('{}').size).toBe(0);
    expect(parseCollapsed('not json').size).toBe(0);
  });
  it('reads the width clamped, with the default for missing or bad values', () => {
    expect(parseSideWidth('300')).toBe(300);
    expect(parseSideWidth('9999')).toBe(520);
    expect(parseSideWidth('100')).toBe(240);
    expect(parseSideWidth('0')).toBe(SIDE_DEFAULT);
    expect(parseSideWidth('x')).toBe(SIDE_DEFAULT);
  });
});
