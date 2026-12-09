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

/** Where a paired phone keeps its device token (its own storage: the installed iOS app is separate). */
export const DEVICE_TOKEN_KEY = 'deviceToken';

export interface PairingProgress {
  /** The daemon accepted the code; compare these words with the computer. */
  onWords(words: string[], expiresAt: string, hostname?: string): void;
}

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
  /** Close code + reason of the last disconnect (4401 unauthorized, 4410 revoked, 4429 rate limited). */
  lastClose: { code: number; reason: string } | null = null;
  /** Last time a welcome arrived (ph-offline "Last seen"). */
  lastOpenAt: number | null = null;

  constructor(token: string | null) {
    this.#token = token;
  }

  get hasToken(): boolean {
    return !!this.#token;
  }

  connect(): void {
    this.#closed = false;
    if (this.#ws && this.#ws.readyState <= WebSocket.OPEN) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${WS_PATH}`);
    this.#ws = ws;
    this.#setState('connecting');
    ws.onopen = () =>
      ws.send(JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, token: this.#token ?? undefined }));
    ws.onmessage = (ev) => this.#onFrame(JSON.parse(String(ev.data)) as ServerFrame);
    ws.onclose = (ev) => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      this.lastClose = { code: ev.code, reason: ev.reason };
      for (const p of this.#pending.values()) p.reject(new Error('disconnected'));
      this.#pending.clear();
      if (ev.code === 4401 || ev.code === 4410 || ev.code === 4429) {
        // A device token the daemon no longer knows (revoked, unpaired) is useless: forget it.
        if (ev.code !== 4429 && this.#token && this.#token === localStorage.getItem(DEVICE_TOKEN_KEY)) {
          localStorage.removeItem(DEVICE_TOKEN_KEY);
          this.#token = null;
        }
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

  /**
   * Pair this device (ph-pair → ph-confirm): hello with the one-time code, wait while the computer
   * compares words, then keep the device token in this app's own storage and stay connected.
   * Rejects with the close reason on a wrong code, a "they don't match", or a timeout.
   */
  pair(code: string, deviceName: string, progress: PairingProgress): Promise<void> {
    this.#closed = true;
    this.#ws?.close();
    this.#closed = false;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${WS_PATH}`);
    this.#ws = ws;
    this.#setState('connecting');
    const standalone =
      matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    return new Promise((resolve, reject) => {
      let welcomed = false;
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            type: 'hello',
            protocol: PROTOCOL_VERSION,
            pairing: { code, deviceName, kind: standalone ? 'installed-app' : 'browser' },
          }),
        );
      ws.onmessage = (ev) => {
        const f = JSON.parse(String(ev.data)) as ServerFrame;
        if (f.type === 'pairing') progress.onWords(f.words, f.expiresAt, f.hostname);
        else if (f.type === 'welcome') {
          if (f.deviceToken) {
            localStorage.setItem(DEVICE_TOKEN_KEY, f.deviceToken);
            this.#token = f.deviceToken;
          }
          welcomed = true;
          this.#adopt(ws);
          this.#onFrame(f);
          resolve();
        }
      };
      ws.onclose = (ev) => {
        if (welcomed) return;
        if (this.#ws === ws) this.#ws = null;
        this.lastClose = { code: ev.code, reason: ev.reason };
        this.#setState('unauthorized');
        reject(new Error(ev.reason || 'pairing failed'));
      };
    });
  }

  /** Forget this device's pairing locally (after unpair). */
  forgetDevice(): void {
    localStorage.removeItem(DEVICE_TOKEN_KEY);
    this.#token = null;
  }

  /** Install the normal handlers on a socket that finished pairing. */
  #adopt(ws: WebSocket): void {
    ws.onmessage = (ev) => this.#onFrame(JSON.parse(String(ev.data)) as ServerFrame);
    ws.onclose = (ev) => {
      if (this.#ws !== ws) return;
      this.#ws = null;
      this.lastClose = { code: ev.code, reason: ev.reason };
      for (const p of this.#pending.values()) p.reject(new Error('disconnected'));
      this.#pending.clear();
      if (ev.code === 4401 || ev.code === 4410) {
        this.forgetDevice();
        this.#setState('unauthorized');
        return;
      }
      this.#setState('offline');
      if (!this.#closed) setTimeout(() => this.connect(), Math.min(10_000, 400 * 2 ** this.#retry++));
    };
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
      this.lastOpenAt = Date.now();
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
/** True when this window holds a desktop token (Electron launch or `npm run dev`): the desktop UI. */
export function hasDesktopToken(): boolean {
  readToken();
  return !!(
    sessionStorage.getItem('desktopToken') ??
    document.querySelector<HTMLMetaElement>('meta[name="dev-token"]')?.content
  );
}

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
    localStorage.getItem(DEVICE_TOKEN_KEY)
  );
}
