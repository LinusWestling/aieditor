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
