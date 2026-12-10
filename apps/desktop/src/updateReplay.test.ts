import { describe, expect, it } from 'vitest';
import { createUpdateReplayGate } from './updateReplay.ts';

const downloaded = { state: 'downloaded', version: '1.2.3' } as const;

describe('createUpdateReplayGate', () => {
  it('allows a meaningful replay before any live event', () => {
    const gate = createUpdateReplayGate();
    expect(gate.replay(downloaded)).toBe(true);
    expect(gate.live()).toBe(true);
  });

  it('does not replay the empty state', () => {
    const gate = createUpdateReplayGate();
    expect(gate.replay({ state: 'none' })).toBe(false);
  });

  it('suppresses replay once a live event arrives first', () => {
    const gate = createUpdateReplayGate();
    expect(gate.live()).toBe(true);
    expect(gate.replay(downloaded)).toBe(false);
  });

  it('suppresses replay and live events after unsubscribe', () => {
    const gate = createUpdateReplayGate();
    gate.stop();
    expect(gate.replay(downloaded)).toBe(false);
    expect(gate.live()).toBe(false);
  });
});
