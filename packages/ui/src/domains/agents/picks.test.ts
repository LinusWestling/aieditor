import type { AgentBackendInfo } from '@aieditor/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastPick, lastPickFor, newChatPreset, rememberMode, rememberPick } from './picks.ts';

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

describe('newChatPreset', () => {
  it('carries another harness, model and its last supported effort into a draft', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    rememberPick('codex', 'gpt-large', 'high');
    rememberPick('codex', 'gpt-small', 'medium');
    const info = {
      backend: 'codex-acp',
      efforts: ['low', 'high'],
      defaultEffort: 'low',
    } as AgentBackendInfo;

    expect(newChatPreset('codex', 'gpt-large', info)).toEqual({
      provider: 'codex',
      backend: 'codex-acp',
      model: 'gpt-large',
      effort: 'high',
    });
    expect(newChatPreset('codex', 'gpt-small', info).effort).toBe('low');
  });
});
