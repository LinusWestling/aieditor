import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recheckOnFocus } from './agentsSync.ts';

describe('recheckOnFocus', () => {
  const g = globalThis as Record<string, unknown>;
  let win: EventTarget;
  beforeEach(() => {
    win = new EventTarget();
    g.window = win;
    g.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete g.window;
    delete g.document;
  });

  it('keeps re-checking for the second caller after the first one unmounts', () => {
    vi.setSystemTime(1_000_000);
    const a = vi.fn(async () => {});
    const b = vi.fn(async () => {});
    const offA = recheckOnFocus(a);
    const offB = recheckOnFocus(b);
    offA();
    win.dispatchEvent(new Event('focus'));
    expect(a.mock.calls.length + b.mock.calls.length).toBe(1);
    expect(b).toHaveBeenCalledTimes(1);

    offB();
    vi.setSystemTime(2_000_000);
    win.dispatchEvent(new Event('focus'));
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('runs one re-check per focus however many callers are subscribed', () => {
    vi.setSystemTime(3_000_000);
    const a = vi.fn(async () => {});
    const offA = recheckOnFocus(a);
    const offB = recheckOnFocus(a);
    win.dispatchEvent(new Event('focus'));
    expect(a).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });
});
