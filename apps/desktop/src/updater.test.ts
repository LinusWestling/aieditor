import { EventEmitter } from 'node:events';
import { envVar, type UpdateEvent } from '@aieditor/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  quitAndInstall: vi.fn(),
  setFeedURL: vi.fn(),
}));

vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getAppPath: () => '/missing',
    relaunch: vi.fn(),
    exit: vi.fn(),
  },
  autoUpdater: new EventEmitter(),
}));

vi.mock('electron-updater', () => ({
  autoUpdater: Object.assign(new EventEmitter(), mocks),
}));

import { createUpdater } from './updater.ts';

describe('createUpdater checks', () => {
  beforeEach(() => {
    process.env[envVar('UPDATE_URL')] = 'https://updates.example.test';
    mocks.checkForUpdates.mockImplementation(async () => {});
  });

  afterEach(() => {
    delete process.env[envVar('UPDATE_URL')];
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('checks on launch and on activity, throttling repeated focus events', async () => {
    vi.useFakeTimers();
    const updater = createUpdater(
      () => {},
      async () => {},
    );
    updater.start();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(1);

    updater.activity();
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    updater.activity();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('keeps the periodic timer after a feed access error', async () => {
    vi.useFakeTimers();
    mocks.checkForUpdates.mockImplementation(async () => {
      const { autoUpdater } = await import('electron-updater');
      autoUpdater.emit('error', Object.assign(new Error('HttpError: 404'), { statusCode: 404 }));
    });
    const updater = createUpdater(
      () => {},
      async () => {},
    );
    updater.start();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(updater.state().state).toBe('error');
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(2);
  });
});

describe('createUpdater without a feed', () => {
  it('reports updates as off with the reason, not as up to date, and never checks', async () => {
    delete process.env[envVar('UPDATE_URL')];
    const saved = process.resourcesPath;
    Object.defineProperty(process, 'resourcesPath', { value: '/no-such-dir', configurable: true });
    try {
      const events: UpdateEvent[] = [];
      const u = createUpdater(
        (e) => events.push(e),
        async () => {},
      );
      await u.check();
      expect(u.state()).toMatchObject({ state: 'off', reason: 'no update feed configured' });
      expect(events.some((e) => e.state === 'none')).toBe(false);
      expect(mocks.checkForUpdates).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'resourcesPath', { value: saved, configurable: true });
    }
  });
});
