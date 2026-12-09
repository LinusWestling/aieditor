import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from '../../core/log.ts';
import { handleMcpMessage, type JsonRpcResponse } from './mcp.ts';
import type { HubService } from './service.ts';
import type { HubTokens } from './tokens.ts';

/** Daemon path of the hub's MCP endpoint (loopback only; the stdio shim posts here). */
export const HUB_HTTP_PATH = '/hub/mcp';
const MAX_BODY = 1_000_000;
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/;

/**
 * HTTP route for the hub MCP endpoint. Requests come from our stdio shim (ACP agents) or from
 * native Claude's `--mcp-config` (W3). Defence in depth:
 * - loopback Host only (the remote proxy forwards with the remote host name, so it never matches)
 * - no browser requests (an `Origin` or `Sec-Fetch-Site` header is refused)
 * - a per-session bearer token that also fixes *which* session is calling.
 */
export function createHubRoute(opts: { hub: HubService; tokens: HubTokens; log: Logger }) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== HUB_HTTP_PATH) return false;
    const deny = (code: number, text: string) => {
      res.writeHead(code, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end(text);
      return true;
    };
    if (!LOOPBACK_HOST.test(req.headers.host ?? '')) return deny(403, 'forbidden');
    if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined)
      return deny(403, 'forbidden');
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return deny(405, 'method not allowed');
    }
    const auth = req.headers.authorization ?? '';
    const callerId = opts.tokens.resolve(auth.startsWith('Bearer ') ? auth.slice(7).trim() : null);
    if (!callerId) return deny(401, 'unauthorized');
    if (!String(req.headers['content-type'] ?? '').includes('application/json'))
      return deny(415, 'json only');

    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return reply(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }
    // A wait can take up to 50 s; if the shim goes away, stop waiting.
    const ctl = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) ctl.abort();
    });
    const log = opts.log;
    if (Array.isArray(body)) {
      const out = (
        await Promise.all(
          body.slice(0, 50).map((m) => handleMcpMessage(opts.hub, callerId, m, log, ctl.signal)),
        )
      ).filter((r): r is JsonRpcResponse => r !== null);
      if (out.length === 0) return accepted(res);
      return reply(res, 200, out);
    }
    const r = await handleMcpMessage(opts.hub, callerId, body, log, ctl.signal);
    return r ? reply(res, 200, r) : accepted(res);
  };
}

function reply(res: ServerResponse, code: number, body: unknown): true {
  if (res.writableEnded || res.destroyed) return true;
  res
    .writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    .end(JSON.stringify(body));
  return true;
}
function accepted(res: ServerResponse): true {
  res.writeHead(202, { 'cache-control': 'no-store' }).end();
  return true;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
