/**
 * The order of an update install (D14: it ends every session), free of Electron so it can be tested.
 * Whatever can fail while the app is still whole runs first; once the daemon is stopped, the only way
 * out is a quit: into the installer, or a relaunch.
 */
export interface InstallSteps {
  /** Work that may fail with everything still running (macOS: Squirrel takes the update). */
  prepare(): Promise<void>;
  /** Stop the daemon and let the quit through. */
  shutdown(): Promise<void>;
  quitAndInstall(): void;
  /** `prepare` failed: nothing was stopped, installing can be tried again. */
  failed(error: string): void;
  /** Installing failed after `shutdown`: relaunch, which starts the daemon again. */
  recover(): void;
}

export function createInstaller(steps: InstallSteps) {
  let phase: 'idle' | 'preparing' | 'installing' = 'idle';
  let recovered = false;
  const recover = () => {
    if (recovered) return;
    recovered = true;
    steps.recover();
  };
  return {
    /** A second call while one is under way does nothing. */
    async install(): Promise<void> {
      if (phase !== 'idle') return;
      phase = 'preparing';
      try {
        await steps.prepare();
      } catch (e) {
        phase = 'idle';
        steps.failed((e as Error).message);
        return;
      }
      phase = 'installing';
      try {
        await steps.shutdown();
        steps.quitAndInstall();
      } catch {
        recover();
      }
    },
    /** The updater reported an error. True when it belongs to an install under way and is handled here. */
    error(): boolean {
      if (phase === 'installing') recover();
      return phase !== 'idle'; // while preparing, `prepare` rejects by itself
    },
  };
}

/** Electron's own `autoUpdater` (Squirrel.Mac), as far as it is used here. */
export interface SquirrelUpdater {
  on(event: 'update-downloaded', listener: () => void): unknown;
  once(event: 'update-downloaded', listener: () => void): unknown;
  once(event: 'error', listener: (e: Error) => void): unknown;
  off(event: 'update-downloaded', listener: () => void): unknown;
  off(event: 'error', listener: (e: Error) => void): unknown;
  checkForUpdates(): void;
}

/**
 * macOS: electron-updater has only downloaded the zip; Squirrel fetches and verifies it from
 * electron-updater's local proxy when asked. Returns the function that asks and waits for the answer.
 */
export function squirrelStage(native: SquirrelUpdater, timeoutMs = 120_000): () => Promise<void> {
  let staged = false;
  native.on('update-downloaded', () => {
    staged = true;
  });
  return () =>
    new Promise((resolve, reject) => {
      if (staged) return resolve();
      const finish = (error?: Error) => {
        clearTimeout(timer);
        native.off('update-downloaded', onDone);
        native.off('error', finish);
        if (error) reject(error);
        else resolve();
      };
      const onDone = () => finish();
      const timer = setTimeout(() => finish(new Error('macOS did not accept the update in time')), timeoutMs);
      native.once('update-downloaded', onDone);
      native.once('error', finish);
      try {
        native.checkForUpdates();
      } catch (e) {
        finish(e as Error);
      }
    });
}
