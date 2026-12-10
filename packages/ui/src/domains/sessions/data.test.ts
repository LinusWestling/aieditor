import type { ChatItem, PermissionRequest, SessionSummary, SpawnRequest } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { FakeApi, flush } from '../../../test/support/fakeApi.ts';
import { permissionStore, sessionStore, spawnStore, transcriptStores } from './data.ts';

const ses = (id: string, createdAt: string, o: Partial<SessionSummary> = {}) =>
  ({ id, repoId: 'r', createdAt, title: id, state: 'idle', ...o }) as SessionSummary;
const item = (id: string, text: string) => ({ id, kind: 'agent', text }) as unknown as ChatItem;
const perm = (id: string, sessionId: string) => ({ id, sessionId }) as PermissionRequest;
const spawn = (id: string, task: string) => ({ id, parentSessionId: 'p', task }) as unknown as SpawnRequest;

const open = () => {
  const api = new FakeApi();
  api.state = 'open';
  return api;
};
const ids = (l: Array<{ id: string }>) => l.map((x) => x.id);

describe('sessions store', () => {
  it('lists every repository oldest first and keeps that order on events', async () => {
    const api = open().answer('session.list', (p) => {
      expect(p).toEqual({});
      return [ses('b', '2', { repoId: 'other' }), ses('a', '1')];
    });
    const store = sessionStore(api);
    store.subscribe(() => {});
    await flush();
    expect(ids(store.getSnapshot().data)).toEqual(['a', 'b']);
    api.emit('session.created', ses('c', '3'));
    api.emit('session.updated', ses('a', '1', { state: 'running' }));
    expect(ids(store.getSnapshot().data)).toEqual(['a', 'b', 'c']);
    expect(store.getSnapshot().data[0]?.state).toBe('running');
    api.emit('session.removed', { sessionId: 'b' });
    expect(ids(store.getSnapshot().data)).toEqual(['a', 'c']);
  });

  it('is one store for every reader of the same client', () => {
    const api = open();
    expect(sessionStore(api)).toBe(sessionStore(api));
  });
});

describe('transcript store', () => {
  it('loads one session and follows only its items', async () => {
    const api = open().answer('session.get', ({ sessionId }) => ({
      summary: ses(sessionId, '1'),
      items: [item('1', 'hello')],
    }));
    const store = transcriptStores(api, 's1');
    store.subscribe(() => {});
    await flush();
    api.emit('session.item', { sessionId: 's2', op: 'append', item: item('x', 'not mine') });
    api.emit('session.item', { sessionId: 's1', op: 'append', item: item('2', 'stream') });
    api.emit('session.item', { sessionId: 's1', op: 'replace', item: item('2', 'streamed') });
    expect(store.getSnapshot().data.map((i) => (i as unknown as { text: string }).text)).toEqual([
      'hello',
      'streamed',
    ]);
  });
});

describe('permission and spawn stores', () => {
  it('permissions: added on requested, dropped on resolved', async () => {
    const api = open().answer('permission.list', () => [perm('p1', 's1')]);
    const store = permissionStore(api);
    store.subscribe(() => {});
    await flush();
    api.emit('permission.requested', perm('p2', 's2'));
    api.emit('permission.resolved', { requestId: 'p1' } as never);
    expect(ids(store.getSnapshot().data)).toEqual(['p2']);
  });

  it('spawn requests: a repeated request replaces the open one in place', async () => {
    const api = open().answer('hub.spawn.list', () => [spawn('r1', 'a'), spawn('r2', 'b')]);
    const store = spawnStore(api);
    store.subscribe(() => {});
    await flush();
    api.emit('hub.spawnRequested', spawn('r1', 'a2'));
    expect(store.getSnapshot().data.map((r) => (r as unknown as { task: string }).task)).toEqual(['a2', 'b']);
    api.emit('hub.spawnResolved', { requestId: 'r2' } as never);
    expect(ids(store.getSnapshot().data)).toEqual(['r1']);
  });
});
