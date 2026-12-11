import { describe, expect, it } from 'vitest';
import { createKeepAwake } from './keepAwake.ts';

function fakeBlocker() {
  const active = new Set<number>();
  const started: string[] = [];
  return {
    active,
    started,
    start(type: string) {
      started.push(type);
      active.add(started.length - 1); // Electron's first id is 0
      return started.length - 1;
    },
    stop(id: number) {
      active.delete(id);
    },
  };
}

describe('keepAwake', () => {
  it.each(['darwin', 'win32'] as const)('holds one blocker while on, releases it when off (%s)', (os) => {
    const b = fakeBlocker();
    const k = createKeepAwake(b, os);
    k.set(true);
    k.set(true);
    expect(b.started).toEqual(['prevent-app-suspension']);
    expect(b.active.size).toBe(1);
    k.set(false);
    k.set(false);
    expect(b.active.size).toBe(0);
    k.set(true);
    expect(b.active.size).toBe(1);
  });

  it('releases on close and ignores a late message from the stopping daemon', () => {
    const b = fakeBlocker();
    const k = createKeepAwake(b, 'darwin');
    k.set(true);
    k.close();
    k.set(true);
    expect(b.active.size).toBe(0);
    expect(b.started).toHaveLength(1);
  });

  it('does nothing on Linux', () => {
    const b = fakeBlocker();
    createKeepAwake(b, 'linux').set(true);
    expect(b.started).toEqual([]);
  });
});
