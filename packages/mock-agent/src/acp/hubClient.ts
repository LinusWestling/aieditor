/**
 * The mock as an MCP client of the hub (ARCHITECTURE §4.4): it spawns the stdio server it was
 * given in session/new.mcpServers (normally the daemon's hub-shim) and calls the hub tools on it,
 * exactly like a real CLI would. HTTP servers (type 'http') are spoken to with plain POSTs.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { HUB_MCP_NAME } from '@aieditor/shared';
import { Peer, RPC, RpcError } from '../jsonrpc.ts';
import type { McpServerSpec } from './session.ts';

export const MCP_PROTOCOL_VERSION = '2025-06-18';

export interface McpCallResult {
  isError: boolean;
  /** structuredContent when the server sent it, else the text parsed as JSON when it parses. */
  data: unknown;
  text: string;
}

interface Transport {
  request<T>(method: string, params?: unknown): Promise<T>;
  notify(method: string, params?: unknown): void;
  close(): void;
}

function stdioTransport(spec: McpServerSpec, cwd: string): Transport {
  if (!spec.command) throw new Error(`MCP server ${spec.name} has no command`);
  const env = { ...process.env };
  for (const e of spec.env ?? []) env[e.name] = e.value;
  const child: ChildProcess = spawn(spec.command, spec.args ?? [], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (d: string) => {
    stderr = (stderr + d).slice(-2000);
  });
  const peer = new Peer(child.stdout as Readable, child.stdin as NonNullable<typeof child.stdin>, {
    request: async (method) => {
      if (method === 'ping') return {};
      if (method === 'roots/list') return { roots: [{ uri: `file://${cwd}`, name: 'checkout' }] };
      throw new RpcError(RPC.methodNotFound, `${method} not supported by the mock client`);
    },
    notification: () => {},
  });
  const failed = new Promise<never>((_, reject) => {
    child.once('error', (e) => reject(new Error(`could not start ${spec.command}: ${e.message}`)));
    child.once('exit', (code) =>
      reject(new Error(`MCP server ${spec.name} exited (${code})${stderr ? `: ${stderr.trim()}` : ''}`)),
    );
  });
  failed.catch(() => {});
  return {
    request: <T>(method: string, params?: unknown) => Promise.race([peer.request<T>(method, params), failed]),
    notify: (method, params) => peer.notify(method, params),
    close: () => {
      child.stdin?.end();
      if (child.exitCode === null) child.kill();
    },
  };
}

function httpTransport(spec: McpServerSpec): Transport {
  if (!spec.url) throw new Error(`MCP server ${spec.name} has no url`);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  for (const h of spec.headers ?? []) headers[h.name] = h.value;
  let id = 0;
  const post = async (body: unknown) => {
    const res = await fetch(spec.url as string, { method: 'POST', headers, body: JSON.stringify(body) });
    const sid = res.headers.get('mcp-session-id');
    if (sid) headers['mcp-session-id'] = sid;
    if (!res.ok) throw new Error(`MCP server ${spec.name}: HTTP ${res.status}`);
    const text = await res.text();
    if (!text) return undefined;
    // Accept both a JSON body and a single SSE `data:` event.
    const json = text.startsWith('{') ? text : (text.match(/^data: (.*)$/m)?.[1] ?? '{}');
    return JSON.parse(json) as { result?: unknown; error?: { code: number; message: string } };
  };
  return {
    async request<T>(method: string, params?: unknown) {
      const msg = await post({ jsonrpc: '2.0', id: ++id, method, params: params ?? {} });
      if (msg?.error) throw new RpcError(msg.error.code, msg.error.message);
      return msg?.result as T;
    },
    notify(method, params) {
      void post({ jsonrpc: '2.0', method, params: params ?? {} }).catch(() => {});
    },
    close() {},
  };
}

export class McpClient {
  readonly name: string;
  #t: Transport;
  #ready: Promise<void>;
  tools: string[] = [];

  constructor(spec: McpServerSpec, cwd: string, clientInfo: { name: string; version: string }) {
    this.name = spec.name;
    const t = spec.type === 'http' || spec.type === 'sse' ? httpTransport(spec) : stdioTransport(spec, cwd);
    this.#t = t;
    this.#ready = (async () => {
      await t.request('initialize', {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { roots: { listChanged: false } },
        clientInfo,
      });
      t.notify('notifications/initialized');
      const list = await t.request<{ tools: { name: string }[] }>('tools/list', {});
      this.tools = list.tools.map((x) => x.name);
    })();
    this.#ready.catch(() => {});
  }

  ready(): Promise<void> {
    return this.#ready;
  }

  async call(tool: string, args: Record<string, unknown>): Promise<McpCallResult> {
    await this.#ready;
    const r = await this.#t.request<{
      isError?: boolean;
      structuredContent?: unknown;
      content?: { type: string; text?: string }[];
    }>('tools/call', { name: tool, arguments: args });
    const text = (r.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    let data = r.structuredContent;
    if (data === undefined) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    return { isError: r.isError === true, data, text };
  }

  close(): void {
    this.#t.close();
  }
}

/** The hub among a session's MCP servers: by name, else the only server passed. */
export function findHubSpec(servers: McpServerSpec[]): McpServerSpec | undefined {
  return servers.find((s) => s.name === HUB_MCP_NAME) ?? (servers.length === 1 ? servers[0] : undefined);
}

/**
 * Resolve `{{name.path.0.field}}` placeholders in scenario args against saved hub results.
 * A string that is only one placeholder keeps the value's type. With `only`, placeholders whose first
 * segment is not `only` are left as written (filled later).
 */
export function fillArgs(value: unknown, saved: Record<string, unknown>, only?: string): unknown {
  const skip = (p: string) => only !== undefined && p.trim().split('.')[0] !== only;
  if (typeof value === 'string') {
    const whole = value.match(/^\{\{([^}]+)\}\}$/);
    if (whole) return skip(whole[1] as string) ? value : lookup(saved, whole[1] as string);
    return value.replace(/\{\{([^}]+)\}\}/g, (m, p: string) =>
      skip(p) ? m : String(lookup(saved, p) ?? ''),
    );
  }
  if (Array.isArray(value)) return value.map((v) => fillArgs(v, saved, only));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillArgs(v, saved, only)]));
  return value;
}

function lookup(root: Record<string, unknown>, p: string): unknown {
  let cur: unknown = root;
  for (const key of p.trim().split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}
