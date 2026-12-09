/**
 * Newline-delimited JSON-RPC 2.0 over a pair of streams, the framing ACP v1 and MCP stdio both use.
 * Small on purpose: the mock agent, its MCP client and the tests share it.
 */
import type { Readable, Writable } from 'node:stream';

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export class RpcError extends Error {
  readonly code: number;
  readonly data?: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

/** Standard codes used by ACP v1 (protocol/v1/error). */
export const RPC = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  authRequired: -32000,
  resourceNotFound: -32002,
  quotaExceeded: -32003,
} as const;

export interface PeerHandlers {
  request(method: string, params: unknown): Promise<unknown>;
  notification(method: string, params: unknown): void;
}

interface Pending {
  resolve(v: unknown): void;
  reject(e: unknown): void;
}

export class Peer {
  #out: Writable;
  #nextId = 1;
  #pending = new Map<number | string, Pending>();
  #buf = '';
  #closed = false;
  #handlers: PeerHandlers;
  onClose?: () => void;

  constructor(input: Readable, output: Writable, handlers: PeerHandlers) {
    this.#out = output;
    this.#handlers = handlers;
    input.setEncoding('utf8');
    input.on('data', (chunk: string) => this.#onData(chunk));
    input.on('end', () => this.#close());
    input.on('close', () => this.#close());
  }

  get closed(): boolean {
    return this.#closed;
  }

  request<T = unknown>(method: string, params?: unknown): Promise<T> {
    if (this.#closed) return Promise.reject(new RpcError(RPC.internal, 'connection closed'));
    const id = this.#nextId++;
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.#send({ jsonrpc: '2.0', id, method, params: params ?? {} });
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.#closed) return;
    this.#send({ jsonrpc: '2.0', method, params: params ?? {} });
  }

  #send(msg: unknown): void {
    this.#out.write(`${JSON.stringify(msg)}\n`);
  }

  #close(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const p of this.#pending.values()) p.reject(new RpcError(RPC.internal, 'connection closed'));
    this.#pending.clear();
    this.onClose?.();
  }

  #onData(chunk: string): void {
    this.#buf += chunk;
    let nl = this.#buf.indexOf('\n');
    while (nl >= 0) {
      const line = this.#buf.slice(0, nl).trim();
      this.#buf = this.#buf.slice(nl + 1);
      if (line) this.#onLine(line);
      nl = this.#buf.indexOf('\n');
    }
  }

  #onLine(line: string): void {
    let msg: {
      id?: number | string | null;
      method?: string;
      params?: unknown;
      result?: unknown;
      error?: { code: number; message: string; data?: unknown };
    };
    try {
      msg = JSON.parse(line);
    } catch {
      this.#send({ jsonrpc: '2.0', id: null, error: { code: RPC.parse, message: 'parse error' } });
      return;
    }
    if (msg.method !== undefined) {
      if (msg.id === undefined || msg.id === null) {
        try {
          this.#handlers.notification(msg.method, msg.params);
        } catch {
          /* notifications never answer */
        }
        return;
      }
      const id = msg.id;
      this.#handlers.request(msg.method, msg.params).then(
        (result) => this.#send({ jsonrpc: '2.0', id, result: result ?? null }),
        (e: unknown) => {
          const err =
            e instanceof RpcError
              ? { code: e.code, message: e.message, ...(e.data === undefined ? {} : { data: e.data }) }
              : { code: RPC.internal, message: e instanceof Error ? e.message : String(e) };
          this.#send({ jsonrpc: '2.0', id, error: err });
        },
      );
      return;
    }
    if (msg.id === undefined || msg.id === null) return;
    const p = this.#pending.get(msg.id);
    if (!p) return;
    this.#pending.delete(msg.id);
    if (msg.error) p.reject(new RpcError(msg.error.code, msg.error.message, msg.error.data));
    else p.resolve(msg.result);
  }
}
