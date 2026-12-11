/**
 * The one idle-sleep blocker (D47), driven by the daemon's `keepAwake` messages. `prevent-app-suspension`
 * stops the computer from sleeping when idle; the display still turns off and the screen still locks.
 * No system power setting is changed, and the OS drops the blocker if this process dies.
 */
export interface Blocker {
  start(type: 'prevent-app-suspension'): number;
  stop(id: number): unknown;
}

export interface KeepAwake {
  set(on: boolean): void;
  /** The daemon is stopping or gone: release, and ignore anything it still sends. */
  close(): void;
}

export function createKeepAwake(blocker: Blocker, platform: NodeJS.Platform): KeepAwake {
  let id: number | null = null;
  let closed = false;
  const supported = platform === 'darwin' || platform === 'win32';
  const set = (on: boolean) => {
    if (!supported || closed || on === (id !== null)) return;
    if (id === null) id = blocker.start('prevent-app-suspension');
    else {
      blocker.stop(id);
      id = null;
    }
  };
  return {
    set,
    close: () => {
      set(false);
      closed = true;
    },
  };
}
