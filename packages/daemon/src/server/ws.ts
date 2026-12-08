import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import {
  type AppInfo,
  CLOSE,
  type ClientRole,
  DESKTOP_ONLY_TOPICS,
  type EventTopic,
  HELLO_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type ServerFrame,
  WS_PATH,
} from '@aieditor/shared';
import { type WebSocket, WebSocketServer } from 'ws';
import type { EventBus } from '../core/events.ts';
import type { Logger } from '../core/log.ts';
import type { Router } from '../core/router.ts';
import { type DeviceAuthority, type OriginPolicy, secretEquals } from './auth.ts';

const MAX_FRAME = 4 * 1024 * 1024;

interface Client {
  id: string;
  ws: WebSocket;
  role: ClientRole;
  deviceId?: string;
  topics: Set<string>;
}

export interface WsDeps {
  router: Router;
  bus: EventBus;
  log: Logger;
  policy: OriginPolicy;
  desktopToken: string;
  devices: DeviceAuthority;
  appInfo: (role: ClientRole) => AppInfo;
}

/** The single authenticated WebSocket endpoint, shared by desktop and phone (D8). */
export class WsServer {
  #wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  #clients = new Set<Client>();
  #deps: WsDeps;

  constructor(deps: WsDeps) {
    this.#deps = deps;
    deps.bus.onAny((topic, data, seq) => this.#broadcast(topic, data, seq));
  }

  get clientCount(): number {
    return this.#clients.size;
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const { policy, log } = this.#deps;
    const url = new URL(req.url ?? '/', 'http://x');
    if (
      url.pathname !== WS_PATH ||
      !policy.hostOk(req.headers.host) ||
      !policy.originOk(req.headers.origin)
    ) {
      log.warn('rejected websocket upgrade', { path: url.pathname, origin: req.headers.origin ?? null });
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    this.#wss.handleUpgrade(req, socket, head, (ws) => this.#onConnection(ws));
  }

  #onConnection(ws: WebSocket): void {
    const timer = setTimeout(() => ws.close(CLOSE.unauthorized, 'hello timeout'), HELLO_TIMEOUT_MS);
    let client: Client | null = null;
    ws.on('message', async (raw, isBinary) => {
      if (isBinary) return ws.close(CLOSE.protocol, 'binary frames not supported');
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return ws.close(CLOSE.protocol, 'bad json');
      }
      if (!client) {
        clearTimeout(timer);
        client = await this.#hello(ws, msg);
        if (client) this.#clients.add(client);
        return;
      }
      if (msg.type !== 'req' || typeof msg.id !== 'number' || typeof msg.method !== 'string') return;
      if (msg.method === 'events.subscribe') {
        const topics = (msg.params as { topics?: unknown })?.topics;
        if (Array.isArray(topics))
          client.topics = new Set(topics.filter((t): t is string => typeof t === 'string'));
        return this.#send(ws, { type: 'res', id: msg.id, ok: true, result: { topics: [...client.topics] } });
      }
      const out = await this.#deps.router.dispatch(msg.method, msg.params, {
        role: client.role,
        clientId: client.id,
        deviceId: client.deviceId,
      });
      this.#send(ws, { type: 'res', id: msg.id, ...out } as ServerFrame);
    });
    ws.on('close', () => {
      clearTimeout(timer);
      if (client) this.#clients.delete(client);
    });
  }

  async #hello(ws: WebSocket, msg: Record<string, unknown>): Promise<Client | null> {
    const { desktopToken, devices, appInfo } = this.#deps;
    if (msg.type !== 'hello' || msg.protocol !== PROTOCOL_VERSION) {
      ws.close(CLOSE.protocol, 'expected hello');
      return null;
    }
    const token = typeof msg.token === 'string' ? msg.token : '';
    let role: ClientRole | null = null;
    let deviceId: string | undefined;
    let deviceToken: string | undefined;
    if (token && secretEquals(token, desktopToken)) role = 'desktop';
    else if (token) {
      const d = await devices.verify(token);
      if (d) {
        role = 'device';
        deviceId = d.deviceId;
      }
    } else if (msg.pairing && typeof msg.pairing === 'object') {
      const p = msg.pairing as Record<string, unknown>;
      const paired = await devices.pair(
        String(p.code ?? ''),
        String(p.deviceName ?? 'Device').slice(0, 80),
        p.kind === 'browser' ? 'browser' : 'installed-app',
      );
      if (paired) {
        role = 'device';
        deviceId = paired.deviceId;
        deviceToken = paired.token;
      }
    }
    if (!role) {
      ws.close(CLOSE.unauthorized, 'unauthorized');
      return null;
    }
    const client: Client = { id: randomUUID(), ws, role, deviceId, topics: new Set() };
    this.#send(ws, {
      type: 'welcome',
      protocol: PROTOCOL_VERSION,
      role,
      app: appInfo(role),
      ...(deviceId ? { deviceId } : {}),
      ...(deviceToken ? { deviceToken } : {}),
    });
    return client;
  }

  #broadcast(topic: EventTopic, data: unknown, seq: number): void {
    const frame = JSON.stringify({ type: 'event', topic, data, seq });
    for (const c of this.#clients) {
      if (c.role !== 'desktop' && DESKTOP_ONLY_TOPICS.has(topic)) continue;
      if (!c.topics.has(topic) && !c.topics.has('*')) continue;
      c.ws.send(frame);
    }
  }

  #send(ws: WebSocket, frame: ServerFrame): void {
    ws.send(JSON.stringify(frame));
  }

  /** Close a revoked device's connections at once (st-revoke). */
  dropDevice(deviceId: string): void {
    for (const c of this.#clients) if (c.deviceId === deviceId) c.ws.close(CLOSE.revoked, 'revoked');
  }

  close(): void {
    for (const c of this.#clients) c.ws.close(1001, 'shutting down');
    this.#wss.close();
  }
}
