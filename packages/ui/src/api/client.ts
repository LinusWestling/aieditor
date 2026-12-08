import {
  type AppInfo,
  type ClientRole,
  type EventMap,
  type EventTopic,
  type MethodName,
  type MethodParams,
  type MethodResult,
  PROTOCOL_VERSION,
  type RpcError,
  type ServerFrame,
  WS_PATH,
} from '@aieditor/shared';

export type ConnState = 'connecting' | 'open' | 'unauthorized' | 'offline';

export class ApiError extends Error {
  readonly code: RpcError['code'];
  readonly data: unknown;
  constructor(e: RpcError) {
    super(e.message);
    this.code = e.code;
    this.data = e.data;
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
type Listener = (data: never) => void;

/**
 * Typed client for the daemon WebSocket. Same code on desktop and phone (D8).
 * Reconnects with backoff, re-subscribes topics, and rejects in-flight calls on disconnect.
 */
export class ApiClient {
  state: ConnState = 'connecting';
  role: ClientRole | null = null;
  app: AppInfo | null = null;

  #ws: WebSocket | null = null;
  #nextId = 1;
  #pending = new Map<number, Pending>();
  #listeners = new Map<EventTopic, Set<Listener>>();
  #stateListeners = new Set<() => void>();
  #retry = 0;
  #token: string | null;
  #closed = false;

  constructor(token: string | null) {
    this.#token = token;
  }

  connect(): void {
    this.#closed = false;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${WS_PATH}`);
    this.#ws = ws;
    this.#setState('connecting');
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, token: this.#token ?? undefined }));
    ws.onmessage = (ev) => this.#onFrame(JSON.parse(String(ev.data)) as ServerFrame);
    ws.onclose = (ev) => {
      for (const p of this.#pending.values()) p.reject(new Error('disconnected'));
      this.#pending.clear();
      if (ev.code === 4401 || ev.code === 4410) {
        this.#setState('unauthorized');
        return;
      }
      this.#setState('offline');
      if (!this.#closed) {
        const delay = Math.min(10_000, 400 * 2 ** this.#retry++);
        setTimeout(() => this.connect(), delay);
      }
    };
  }

  close(): void {
    this.#closed = true;
    this.#ws?.close();
  }

  call<M extends MethodName>(method: M, params: MethodParams<M>): Promise<MethodResult<M>> {
    const ws = this.#ws;
    if (!ws || this.state !== 'open') return Promise.reject(new Error('not connected'));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      ws.send(JSON.stringify({ type: 'req', id, method, params }));
    });
  }

  on<T extends EventTopic>(topic: T, cb: (data: EventMap[T]) => void): () => void {
    let set = this.#listeners.get(topic);
    if (!set) {
      set = new Set();
      this.#listeners.set(topic, set);
      this.#syncTopics();
    }
    set.add(cb as Listener);
    return () => {
      set.delete(cb as Listener);
    };
  }

  onState(cb: () => void): () => void {
    this.#stateListeners.add(cb);
    return () => this.#stateListeners.delete(cb);
  }

  #onFrame(f: ServerFrame): void {
    if (f.type === 'welcome') {
      this.role = f.role;
      this.app = f.app;
      this.#retry = 0;
      this.#setState('open');
      this.#syncTopics();
    } else if (f.type === 'res') {
      const p = this.#pending.get(f.id);
      if (!p) return;
      this.#pending.delete(f.id);
      if (f.ok) p.resolve(f.result);
      else p.reject(new ApiError(f.error));
    } else if (f.type === 'event') {
      for (const cb of this.#listeners.get(f.topic) ?? []) (cb as (d: unknown) => void)(f.data);
    }
  }

  #syncTopics(): void {
    if (this.state !== 'open' || !this.#ws) return;
    const id = this.#nextId++;
    this.#ws.send(
      JSON.stringify({
        type: 'req',
        id,
        method: 'events.subscribe',
        params: { topics: [...this.#listeners.keys()] },
      }),
    );
  }

  #setState(s: ConnState): void {
    this.state = s;
    for (const cb of this.#stateListeners) cb();
  }
}

/**
 * Where the token comes from, in order:
 * 1. `#token=…` in the URL (Electron desktop launch). Moved to sessionStorage and stripped from the URL.
 * 2. sessionStorage (reload of the same desktop window).
 * 3. `<meta name="dev-token">` (npm run dev only).
 * 4. localStorage device token (paired phone, written by the pairing flow, W5).
 */
export function readToken(): string | null {
  const key = 'desktopToken';
  const m = /(?:^#|&)token=([^&]+)/.exec(location.hash);
  if (m?.[1]) {
    sessionStorage.setItem(key, decodeURIComponent(m[1]));
    history.replaceState(null, '', location.pathname + location.search);
  }
  return (
    sessionStorage.getItem(key) ??
    document.querySelector<HTMLMetaElement>('meta[name="dev-token"]')?.content ??
    localStorage.getItem('deviceToken')
  );
}
