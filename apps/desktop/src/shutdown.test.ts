import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ShutdownProcess, shutdownProcess } from './shutdown.ts';

function fakeProcess() {
  const emitter = new EventEmitter();
  const child = emitter as EventEmitter & ShutdownProcess;
  child.postMessage = vi.fn();
  child.kill = vi.fn();
  return child;
}

afterEach(() => vi.useRealTimers());

describe('shutdownProcess', () => {
  it('waits for exit after requesting shutdown without killing', async () => {
    vi.useFakeTimers();
    const child = fakeProcess();
    const stopped = shutdownProcess(child);

    expect(child.postMessage).toHaveBeenCalledWith({ type: 'shutdown' });
    await vi.advanceTimersByTimeAsync(4999);
    expect(child.kill).not.toHaveBeenCalled();

    child.emit('exit', 0);
    await expect(stopped).resolves.toBeUndefined();
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.listenerCount('exit')).toBe(0);
  });

  it('kills the process at the bounded timeout', async () => {
    vi.useFakeTimers();
    const child = fakeProcess();
    const stopped = shutdownProcess(child);

    await vi.advanceTimersByTimeAsync(5000);
    await expect(stopped).resolves.toBeUndefined();
    expect(child.kill).toHaveBeenCalledOnce();
    expect(child.listenerCount('exit')).toBe(0);
  });

  it('kills immediately if the shutdown request cannot be delivered', async () => {
    vi.useFakeTimers();
    const child = fakeProcess();
    child.postMessage = vi.fn(() => {
      throw new Error('process already exited');
    });

    await shutdownProcess(child);
    expect(child.kill).toHaveBeenCalledOnce();
  });
});
