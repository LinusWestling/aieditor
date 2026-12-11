import { describe, expect, it } from 'vitest';
import { groupSkills, othersRead } from './skillGroups.ts';

describe('skill groups', () => {
  it('keeps shared and Claude-only skills in order and folds plugin skills per plugin', () => {
    const skills = [
      { name: 'delegate' },
      { name: 'k2', source: 'plugin' as const, plugin: 'zebra' },
      { name: 'shots', source: 'claude' as const },
      { name: 'basin', source: 'plugin' as const, plugin: 'zebra' },
      { name: 'x', source: 'plugin' as const, plugin: 'aardvark' },
    ];
    const g = groupSkills(skills);
    expect(g.own.map((s) => s.name)).toEqual(['delegate', 'shots']);
    expect(g.plugins.map((p) => [p.name, p.skills.map((s) => s.name)])).toEqual([
      ['aardvark', ['x']],
      ['zebra', ['k2', 'basin']],
    ]);
  });

  it('only skills in .agents/skills are read by the other agents', () => {
    expect(othersRead({})).toBe(true);
    expect(othersRead({ source: 'claude' })).toBe(false);
    expect(othersRead({ source: 'plugin', plugin: 'p' })).toBe(false);
  });
});
