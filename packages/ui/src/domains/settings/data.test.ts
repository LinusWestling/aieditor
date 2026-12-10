import type { Settings } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { FakeApi, flush } from '../../../test/support/fakeApi.ts';
import { settingsStore } from './data.ts';

describe('settings store', () => {
  it('loads settings.get and takes every settings.changed', async () => {
    const api = new FakeApi().answer('settings.get', () => ({ defaultMode: 'ask' }) as Settings);
    const store = settingsStore(api);
    store.subscribe(() => {});
    expect(store.getSnapshot().data).toBeUndefined();
    api.setState('open');
    await flush();
    expect(store.getSnapshot().data?.defaultMode).toBe('ask');
    api.emit('settings.changed', { defaultMode: 'yolo' } as Settings);
    expect(store.getSnapshot().data?.defaultMode).toBe('yolo');
  });
});
