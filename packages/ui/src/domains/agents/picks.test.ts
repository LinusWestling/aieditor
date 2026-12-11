import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastPick, lastPickFor, rememberMode, rememberPick } from './picks.ts';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe('rememberMode', () => {
  it('persists the mode per provider without replacing other draft picks', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    rememberPick('claude', 'sonnet', 'high');
    rememberMode('claude', 'yolo');
    rememberMode('codex', 'plan');

    expect(lastPickFor('claude')).toMatchObject({ model: 'sonnet', effort: 'high', mode: 'yolo' });
    expect(lastPickFor('codex').mode).toBe('plan');
    expect(lastPickFor('gemini').mode).toBeUndefined();
    expect(lastPick().provider).toBe('claude');
  });
});
