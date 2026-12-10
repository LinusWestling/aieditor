export interface ShutdownProcess {
  postMessage(message: { type: 'shutdown' }): void;
  once(event: 'exit', listener: () => void): unknown;
  off(event: 'exit', listener: () => void): unknown;
  kill(): unknown;
}

export function shutdownProcess(child: ShutdownProcess, timeoutMs = 5000): Promise<void> {
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.off('exit', onExit);
      resolve();
    };
    const killAndFinish = () => {
      child.kill();
      finish();
    };
    const onExit = () => finish();
    const timer = setTimeout(killAndFinish, timeoutMs);
    child.once('exit', onExit);
    try {
      child.postMessage({ type: 'shutdown' });
    } catch {
      killAndFinish();
    }
  });
}
