import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPref, writePref } from './usePref.ts';

const memoryStorage = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
};

afterEach(() => vi.unstubAllGlobals());

describe('readPref / writePref', () => {
  it('round-trips through storage with a parser', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    writePref('w', 280);
    expect(readPref('w', 240, Number)).toBe(280);
    writePref('on', false);
    expect(readPref('on', true, (r) => r === 'true')).toBe(false);
  });

  it('returns the fallback for a missing key', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    expect(readPref('nope', 'x')).toBe('x');
  });

  it('never throws when storage is missing or failing', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readPref('k', 'x')).toBe('x');
    expect(() => writePref('k', 1)).not.toThrow();
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    });
    expect(readPref('k', 7, Number)).toBe(7);
    expect(() => writePref('k', 1)).not.toThrow();
  });
});
