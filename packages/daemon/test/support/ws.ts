import { PROTOCOL_VERSION } from '@aieditor/shared';
import { afterAll } from 'vitest';
import WebSocket from 'ws';

export type Frame = Record<string, unknown>;

export interface WsClient {
  ws: WebSocket;
  /** Events received and not yet taken by `event()`. */
  events: Frame[];
  /** The next non-event frame (welcome, pairing, an uncorrelated response). */
  next(timeoutMs?: number): Promise<Frame>;
  /** Send a request and resolve with the response that carries its id. */
  call(method: string, params?: unknown, timeoutMs?: number): Promise<Frame>;
  /** The next event on `topic` (earlier ones first). */
  event(topic: string, timeoutMs?: number): Promise<Frame>;
  /** Send a raw frame: an object is JSON-encoded, a string goes out as is (malformed input). */
  send(frame: Frame | string): void;
  closed: Promise<{ code: number; reason: string }>;
  close(): void;
}

const open = new Set<WebSocket>();
// Every socket a test opened is closed after its file, whatever the test did.
afterAll(() => {
  for (const ws of open) ws.terminate();
  open.clear();
});

function bounded<T>(what: string, ms: number, start: (resolve: (v: T) => void) => () => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let cancel = () => {};
    const timer = setTimeout(() => {
      cancel();
      reject(new Error(`timed out after ${ms}ms waiting for ${what}`));
    }, ms);
    cancel = start((v) => {
      clearTimeout(timer);
      resolve(v);
    });
  });
}

/**
 * A test client over the daemon's real WebSocket. Sends `hello` (with the protocol version) unless
 * it is `false`. Rejects with `HTTP <status>` when the upgrade is refused.
 */
export async function connect(
  url: string,
  hello: Frame | false,
  opts: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<WsClient> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws`, { headers: opts.headers ?? {} });
  open.add(ws);
  const frames: Frame[] = [];
  const events: Frame[] = [];
  // A waiter for one response id (`specific`) gets its frame before a plain `next()` does.
  type Waiter = { match: (f: Frame) => boolean; resolve: (f: Frame) => void; specific: boolean };
  const waiters: Waiter[] = [];
  const take = (queue: Frame[], match: (f: Frame) => boolean, what: string, ms: number, specific = false) =>
    bounded<Frame>(what, ms, (resolve) => {
      const i = queue.findIndex(match);
      if (i >= 0) {
        resolve(queue.splice(i, 1)[0] as Frame);
        return () => {};
      }
      const w = { match, resolve, specific };
      waiters.push(w);
      return () => {
        const at = waiters.indexOf(w);
        if (at >= 0) waiters.splice(at, 1);
      };
    });
  ws.on('message', (raw) => {
    const f = JSON.parse(raw.toString()) as Frame;
    let i = waiters.findIndex((w) => w.specific && w.match(f));
    if (i < 0) i = waiters.findIndex((w) => w.match(f));
    if (i >= 0) waiters.splice(i, 1)[0]?.resolve(f);
    else (f.type === 'event' ? events : frames).push(f);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.on('close', (code, reason) => {
      open.delete(ws);
      resolve({ code, reason: reason.toString() });
    }),
  );
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => {
      open.delete(ws);
      reject(new Error(`HTTP ${res.statusCode}`));
    });
  });
  const send = (frame: Frame | string) => ws.send(typeof frame === 'string' ? frame : JSON.stringify(frame));
  if (hello) send({ type: 'hello', protocol: PROTOCOL_VERSION, ...hello });
  let id = 0;
  return {
    ws,
    events,
    next: (ms = timeoutMs) => take(frames, (f) => f.type !== 'event', 'a frame', ms),
    call: (method, params = {}, ms = timeoutMs) => {
      id += 1;
      const n = id;
      const res = take(frames, (f) => f.type === 'res' && f.id === n, `the response to ${method}`, ms, true);
      send({ type: 'req', id: n, method, params });
      return res;
    },
    event: (topic, ms = timeoutMs) => take(events, (f) => f.topic === topic, `event ${topic}`, ms),
    send,
    closed,
    close: () => ws.close(),
  };
}

/** One request on its own connection (hello, welcome, request, close). */
export async function rpcOnce(url: string, token: string, method: string, params: unknown) {
  const c = await connect(url, { token });
  try {
    await c.next();
    // biome-ignore lint/suspicious/noExplicitAny: test helper, results are asserted per call
    return (await c.call(method, params)) as { ok: boolean; result?: any; error?: { code: string } };
  } finally {
    c.close();
  }
}
