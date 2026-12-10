import { describe, expect, it } from 'vitest';
import { readEfforts } from '../src/modules/agents/acp/backend.ts';

describe('ACP effort levels (thought_level config option)', () => {
  it('reads the levels, current value and config id the agent advertises', () => {
    const r = readEfforts({
      configOptions: [
        { id: 'model', category: 'model', type: 'select', options: [{ value: 'a' }] },
        {
          id: 'reasoning_effort',
          category: 'thought_level',
          type: 'select',
          currentValue: 'medium',
          options: [{ value: 'low' }, { value: 'medium' }, { group: 'more', options: [{ value: 'high' }] }],
        },
      ],
    });
    expect(r).toEqual({
      configId: 'reasoning_effort',
      efforts: ['low', 'medium', 'high'],
      current: 'medium',
      default: 'medium',
    });
  });

  it('is null without such an option, and drops values that are not plain ids', () => {
    expect(
      readEfforts({ configOptions: [{ id: 'mode', category: 'mode', options: [{ value: 'x' }] }] }),
    ).toBeNull();
    expect(readEfforts({})).toBeNull();
    expect(
      readEfforts({
        configOptions: [
          {
            id: 't',
            category: 'thought_level',
            type: 'select',
            options: [{ value: 'a b;c' }, { value: 'low' }],
          },
        ],
      })?.efforts,
    ).toEqual(['low']);
  });
});

describe('nearestEffort', () => {
  it('keeps an offered level, else picks the closest, the cheaper one on a tie', async () => {
    const { nearestEffort } = await import('../src/modules/agents/acp/backend.ts');
    expect(nearestEffort('low', ['low', 'high', 'max'])).toBe('low');
    // Kimi Highspeed offers on/max only: "low" must not become "max".
    expect(nearestEffort('low', ['on', 'max'])).toBe('on');
    expect(nearestEffort('high', ['on', 'max'])).toBe('on');
    expect(nearestEffort('xhigh', ['on', 'max'])).toBe('max');
    expect(nearestEffort('weird', ['on', 'max'])).toBe('weird');
  });
});

describe('classify: plan lacks the model', () => {
  it('is an agent error with the message, not a sign-in (Kimi Highspeed on a lower plan)', async () => {
    const { classify } = await import('../src/modules/agents/acp/backend.ts');
    const { JsonRpcError } = await import('../src/modules/agents/acp/jsonrpc.ts');
    const msg =
      'Authentication required: Your current subscription does not have access to kimi-for-coding-highspeed. Upgrade to higher-tier Kimi Code plans.';
    expect(classify(new JsonRpcError(-32000, msg))).toEqual({ code: 'agent-error' });
    expect(classify(new JsonRpcError(-32000, 'Authentication required'))).toEqual({ code: 'auth-expired' });
  });
});
