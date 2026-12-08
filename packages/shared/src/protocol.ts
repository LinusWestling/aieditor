/**
 * Wire protocol over the single WebSocket (`/ws`). Same for the desktop UI and the phone (D8).
 *
 * 1. Client opens `/ws` and sends `hello` within 5 s. No token in the URL.
 *    - desktop: `token` = the per-launch desktop token handed over by the Electron shell.
 *    - device:  `token` = the device token from pairing, or `pairing` to pair now.
 * 2. Daemon answers `welcome` (role decides which methods/topics are allowed) or closes 4401.
 * 3. Then `req`/`res` (correlated by id) and `event` frames.
 */

import type { AppInfo, ClientRole } from './domain/system.ts';
import type { EventMap, EventTopic } from './events.ts';
import type { MethodName } from './methods.ts';

export const PROTOCOL_VERSION = 1;
export const WS_PATH = '/ws';
export const HELLO_TIMEOUT_MS = 5000;

export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'bad_request'
  | 'not_found'
  | 'not_implemented'
  | 'conflict'
  | 'unsupported'
  | 'git_failed'
  | 'agent_failed'
  | 'rate_limited'
  | 'internal';

export interface RpcError {
  code: ErrorCode;
  message: string;
  data?: unknown;
}

export interface ClientHello {
  type: 'hello';
  protocol: number;
  token?: string;
  pairing?: { code: string; deviceName: string; kind: 'installed-app' | 'browser' };
}

export interface ServerWelcome {
  type: 'welcome';
  protocol: number;
  role: ClientRole;
  app: AppInfo;
  deviceId?: string;
  /** Only in the welcome that completes pairing. The device stores it; the daemon keeps a hash. */
  deviceToken?: string;
}

export interface RpcRequest {
  type: 'req';
  id: number;
  method: MethodName;
  params: unknown;
}

export type RpcResponse =
  | { type: 'res'; id: number; ok: true; result: unknown }
  | { type: 'res'; id: number; ok: false; error: RpcError };

export interface EventFrame<T extends EventTopic = EventTopic> {
  type: 'event';
  topic: T;
  data: EventMap[T];
  seq: number;
}

export type ClientFrame = ClientHello | RpcRequest;
export type ServerFrame = ServerWelcome | RpcResponse | EventFrame;

/** WebSocket close codes used by the daemon. */
export const CLOSE = {
  unauthorized: 4401,
  forbidden: 4403,
  protocol: 4400,
  revoked: 4410,
} as const;

/** HTTP routes besides the UI's static files. */
export const HTTP = {
  health: '/api/health',
  /** Signed, path-scoped file URLs for the preview tab. */
  files: '/api/files/',
  /** Claude native hooks (loopback only + per-session token). */
  claudeHooks: '/hooks/claude/',
  /** PWA install page reached from the pairing QR. */
  install: '/install',
} as const;
