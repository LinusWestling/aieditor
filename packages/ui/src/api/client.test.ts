import { CLOSE } from '@aieditor/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClient,
  DEVICE_TOKEN_KEY,
  HANDSHAKE_TIMEOUT_MS,
  PING_EVERY_MS,
  PING_TIMEOUT_MS,
  WAKE_PING_TIMEOUT_MS,
} from './client.ts';

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Array<{ type: string; method?: string; token?: string }> = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  constructor() {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  /** Like a dead network: asking to close is not answered by a close event. */
  close() {
    this.readyState = 2;
  }
  welcome() {
    this.readyState = 1;
    this.onopen?.();
    this.onmessage?.({ data: JSON.stringify({ type: 'welcome', role: 'device', app: {} }) });
  }
  serverClose(code: number, reason = '') {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const socket = () => FakeSocket.all.at(-1) as FakeSocket;
const stored = new Map<string, string>();
let api: ApiClient;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  stored.clear();
  stored.set(DEVICE_TOKEN_KEY, 'tok');
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('location', { protocol: 'https:', host: 'mac.example.ts.net' });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
  api = new ApiClient('tok');
  api.connect();
});
afterEach(() => {
  api.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('reconnect', () => {
  it('replaces a socket that never finishes the handshake', async () => {
    await vi.advanceTimersByTimeAsync(HANDSHAKE_TIMEOUT_MS + 1000);
    expect(FakeSocket.all).toHaveLength(2);
    socket().welcome();
    expect(api.state).toBe('open');
  });

  it('notices a socket that stays open but stops answering', async () => {
    socket().welcome();
    const call = expect(api.call('app.info', {})).rejects.toThrow('disconnected');
    await vi.advanceTimersByTimeAsync(PING_EVERY_MS + PING_TIMEOUT_MS + 1000);
    await call;
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('checks the socket on wake and keeps one that answers', async () => {
    socket().welcome();
    api.wake();
    expect(socket().sent.at(-1)?.method).toBe('app.info');
    socket().onmessage?.({ data: JSON.stringify({ type: 'res', id: 99, ok: true, result: {} }) });
    await vi.advanceTimersByTimeAsync(WAKE_PING_TIMEOUT_MS);
    expect(FakeSocket.all).toHaveLength(1);
    api.wake();
    await vi.advanceTimersByTimeAsync(WAKE_PING_TIMEOUT_MS + 1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('retries at once, even over a socket still connecting', () => {
    api.retry();
    expect(FakeSocket.all).toHaveLength(2);
    socket().welcome();
    expect(api.state).toBe('open');
  });

  it('keeps the token when the daemon only says the hello was late', async () => {
    socket().serverClose(CLOSE.unauthorized, 'hello timeout');
    expect(api.state).toBe('offline');
    await vi.advanceTimersByTimeAsync(1000);
    socket().welcome();
    expect(socket().sent[0]?.token).toBe('tok');
  });

  it('gives up on a refused token only after repeats, and never deletes it', async () => {
    for (let i = 0; i < 2; i++) {
      socket().serverClose(CLOSE.unauthorized, 'unauthorized');
      expect(api.state).toBe('offline');
      await vi.advanceTimersByTimeAsync(2000);
    }
    socket().serverClose(CLOSE.unauthorized, 'unauthorized');
    expect(api.state).toBe('unauthorized');
    expect(stored.get(DEVICE_TOKEN_KEY)).toBe('tok');
    api.retry();
    socket().welcome();
    expect(api.state).toBe('open');
  });

  it('waits as long as a rate limit says', async () => {
    socket().serverClose(CLOSE.rateLimited, 'retry in 30s');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('forgets the token on a revoke and stays put', async () => {
    socket().welcome();
    socket().serverClose(CLOSE.revoked, 'revoked');
    api.wake();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.state).toBe('unauthorized');
    expect(stored.has(DEVICE_TOKEN_KEY)).toBe(false);
    expect(FakeSocket.all).toHaveLength(1);
  });
});
