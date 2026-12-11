import { describe, expect, it } from 'vitest';
import { agentChip, clampEffort, effortLabel, effortName } from './effort.ts';

describe('clampEffort', () => {
  it('keeps a supported effort', () => {
    expect(clampEffort('high', ['low', 'high'])).toBe('high');
  });
  it('takes the closest level, lower on a tie', () => {
    expect(clampEffort('max', ['low', 'medium', 'high'])).toBe('high');
    expect(clampEffort('minimal', ['low', 'medium'])).toBe('low');
    expect(clampEffort('medium', ['low', 'high'])).toBe('low');
  });
  it('falls back to the backend default for names it cannot rank', () => {
    expect(clampEffort('turbo', ['low', 'high'], 'high')).toBe('high');
    expect(clampEffort('high', ['on', 'off'])).toBeUndefined();
  });
  it('keeps the wish while the levels are unknown', () => {
    expect(clampEffort('high', undefined)).toBe('high');
    expect(clampEffort(undefined, ['low'])).toBeUndefined();
  });
});

describe('effortLabel', () => {
  it('shortens long names', () => {
    expect(['low', 'medium', 'xhigh'].map(effortLabel)).toEqual(['Low', 'Med', 'XHigh']);
  });
});

describe('agent chip', () => {
  it('names the effort in full next to the model', () => {
    expect(agentChip('Opus', 'medium')).toBe('Opus · Medium effort');
    expect(agentChip('Opus', 'xhigh')).toBe('Opus · X-High effort');
    expect(effortName('max')).toBe('Max');
  });
  it('shows the model alone when the backend takes no effort', () => {
    expect(agentChip('K3.1 Pro', undefined)).toBe('K3.1 Pro');
  });
});
