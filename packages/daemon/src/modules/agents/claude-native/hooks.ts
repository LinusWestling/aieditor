import type { IncomingMessage, ServerResponse } from 'node:http';
import { HTTP } from '@aieditor/shared';
import type { Logger } from '../../../core/log.ts';
import { secretEquals } from '../../../core/signing.ts';
import { HOOK_TOKEN_HEADER } from './settings.ts';

/**
 * `/hooks/claude/<sessionId>` (ARCHITECTURE §4.3 rule 9). This endpoint can answer "allow" to a
 * permission request, so it is as powerful as the keyboard:
 *  - only direct loopback connections with a loopback Host header (the remote route via
 *    tailscale serve / cloudflared also arrives from 127.0.0.1, so proxy headers are refused);
 *  - no browser requests (Origin / Sec-Fetch-Site headers);
 *  - a per-session random token in a header, compared in constant time.
 * `POST …/<id>` carries hook events; `GET …/<id>/rewake` is the asyncRewake long-poll.
 */

export type HookPayload = Record<string, unknown> & { hook_event_name?: string };

export interface HookTarget {
  readonly token: string;
  /** Resolve with the JSON body to answer. `signal` aborts when Claude closes the request. */
  onHook(payload: HookPayload, signal: AbortSignal): Promise<unknown>;
  /** asyncRewake long-poll: text to wake Claude with, `null` for "nothing yet", `'gone'` to stop the waiter. */
  onRewake(signal: AbortSignal): Promise<string | null | 'gone'>;
}

const MAX_BODY = 16 * 1024 * 1024;
const LOOPBACK_ADDR = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const PROXY_OR_BROWSER_HEADERS = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'cf-ray',
  'cdn-loop',
  'tailscale-user-login',
  'tailscale-user-name',
  // Browsers send Origin on cross-origin POSTs and Sec-Fetch-Site on every request. (Not
  // Sec-Fetch-Mode: Node's own fetch sends that one too.)
  'origin',
  'sec-fetch-site',
];

/** Everything except the token. Exported for tests. */
export function hookRequestAllowed(req: IncomingMessage): boolean {
  if (!LOOPBACK_ADDR.has(req.socket.remoteAddress ?? '')) return false;
  if (!LOOPBACK_HOST.test(req.headers.host ?? '')) return false;
  return PROXY_OR_BROWSER_HEADERS.every((h) => req.headers[h] === undefined);
}

export class HookRouter {
  readonly #targets = new Map<string, HookTarget>();
  readonly #log: Logger;

  constructor(log: Logger) {
    this.#log = log;
  }

  register(sessionId: string, target: HookTarget): void {
    this.#targets.set(sessionId, target);
  }

  unregister(sessionId: string, target?: HookTarget): void {
    if (!target || this.#targets.get(sessionId) === target) this.#targets.delete(sessionId);
  }

  /** The `ctx.http.addRoute` handler. */
  readonly route = async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith(HTTP.claudeHooks)) return false;
    const [sessionId, sub, ...rest] = url.pathname.slice(HTTP.claudeHooks.length).split('/');
    const target = sessionId ? this.#targets.get(sessionId) : undefined;
    const token = req.headers[HOOK_TOKEN_HEADER];
    const ok =
      hookRequestAllowed(req) &&
      target !== undefined &&
      typeof token === 'string' &&
      secretEquals(token, target.token) &&
      rest.length === 0;
    if (!ok || !target) {
      this.#log.warn('hook request refused', { path: url.pathname.slice(0, 80) });
      res.writeHead(403, { 'content-type': 'text/plain' }).end('forbidden');
      return true;
    }
    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) ac.abort();
    });
    try {
      if (sub === 'rewake' && req.method === 'GET') {
        const r = await target.onRewake(ac.signal);
        if (ac.signal.aborted) return true;
        if (r === 'gone') res.writeHead(410).end();
        else if (r === null) res.writeHead(204).end();
        else res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(r);
        return true;
      }
      if (sub !== undefined || req.method !== 'POST') {
        res.writeHead(405).end();
        return true;
      }
      const payload = await readJson(req);
      if (!payload) {
        res.writeHead(400).end();
        return true;
      }
      const answer = await target.onHook(payload, ac.signal);
      if (!ac.signal.aborted) {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(answer ?? {}));
      }
    } catch (e) {
      this.#log.error('hook handler failed', { error: String(e) });
      if (!res.headersSent) res.writeHead(500).end();
    }
    return true;
  };
}

async function readJson(req: IncomingMessage): Promise<HookPayload | null> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(c as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as HookPayload) : null;
  } catch {
    return null;
  }
}
