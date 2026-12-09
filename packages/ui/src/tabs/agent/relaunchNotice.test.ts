import { describe, expect, it } from 'vitest';
import { relaunchConfirm, relaunchNotice } from './relaunchNotice.ts';

describe('relaunchNotice', () => {
  it('names the switch and what it waits for', () => {
    expect(relaunchNotice({ reason: 'effort', value: 'medium', waitingOn: 1 })).toBe(
      'Switches to medium effort when 1 sub-agent finishes',
    );
    expect(relaunchNotice({ reason: 'model', value: 'opus', waitingOn: 3 })).toBe(
      'Switches to opus when 3 sub-agents finish',
    );
    expect(relaunchNotice({ reason: 'mode', value: 'yolo', waitingOn: 0 })).toBe(
      'Switches to yolo mode when this turn ends',
    );
  });
  it('the confirm says what Apply now stops', () => {
    expect(relaunchConfirm({ reason: 'effort', value: 'low', waitingOn: 1 })).toBe(
      'This stops 1 running sub-agent.',
    );
    expect(relaunchConfirm({ reason: 'effort', value: 'low', waitingOn: 2 })).toBe(
      'This stops 2 running sub-agents.',
    );
  });
});
