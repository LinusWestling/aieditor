/**
 * Test helpers: drive a mock agent as an ACP client, in-process (fast) or as a real child
 * process (exactly what the daemon launches). Other streams may import these in their tests.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { HUB_MCP_NAME } from '@aieditor/shared';
import { MockAcpAgent } from './acp/agent.ts';
import { extensions } from './acp/extensions.ts';
import { Peer } from './jsonrpc.ts';
import { personaFor } from './personas.ts';

export const MOCK_AGENT_CLI = fileURLToPath(new URL('./cli.ts', import.meta.url));

export interface Notification {
  sessionId: string;
  update: Record<string, unknown> & { sessionUpdate: string };
}

export interface PermissionCall {
  sessionId: string;
  toolCall: Record<string, unknown> & { toolCallId: string; kind?: string; title?: string };
  options: { optionId: string; name: string; kind: string }[];
}

/** Answer for a permission request: an option kind, 'cancelled', or a promise you resolve later. */
export type PermissionPolicy = (
  req: PermissionCall,
) => 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | 'cancelled' | Promise<string>;

export interface MockClient {
  peer: Peer;
  updates: Notification[];
  permissions: PermissionCall[];
  /** Other agent → client notifications (auth/status_update, …). */
  notices: { method: string; params: unknown }[];
  policy: PermissionPolicy;
  initialize(caps?: Record<string, unknown>): Promise<Record<string, unknown>>;
  newSession(
    cwd: string,
    mcpServers?: unknown[],
  ): Promise<{ sessionId: string; modes: { currentModeId: string } }>;
  prompt(sessionId: string, text: string): Promise<{ stopReason: string }>;
  of(sessionId: string, kind?: string): Notification['update'][];
  close(): void;
  child?: ChildProcess;
  stderr: string[];
}

function makeClient(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): MockClient {
  const c = {
    updates: [] as Notification[],
    permissions: [] as PermissionCall[],
    notices: [] as { method: string; params: unknown }[],
    stderr: [] as string[],
    policy: (() => 'allow_once') as PermissionPolicy,
  } as MockClient;
  c.peer = new Peer(input as never, output as never, {
    async request(method, params) {
      if (method === 'session/request_permission') {
        const req = params as PermissionCall;
        c.permissions.push(req);
        const ans = await c.policy(req);
        if (ans === 'cancelled') return { outcome: { outcome: 'cancelled' } };
        const opt = req.options.find((o) => o.kind === ans || o.optionId === ans) ?? req.options[0];
        return { outcome: { outcome: 'selected', optionId: opt?.optionId } };
      }
      throw new Error(`client does not implement ${method}`);
    },
    notification(method, params) {
      if (method === 'session/update') c.updates.push(params as Notification);
      else c.notices.push({ method, params });
    },
  });
  c.initialize = (caps = { subagents: {}, auth: { terminal: true } }) =>
    c.peer.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: caps,
      clientInfo: { name: 'test-client', version: '0' },
    });
  c.newSession = (cwd, mcpServers = []) => c.peer.request('session/new', { cwd, mcpServers });
  c.prompt = (sessionId, text) =>
    c.peer.request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
  c.of = (sessionId, kind) =>
    c.updates
      .filter((u) => u.sessionId === sessionId && (!kind || u.update.sessionUpdate === kind))
      .map((u) => u.update);
  return c;
}

export interface StartOptions {
  as: string;
  backend?: string;
  env?: Record<string, string>;
}

/** In-process agent over a pair of pipes. `exit` is captured instead of killing the test runner. */
export function startInProcess(
  opts: StartOptions,
): MockClient & { exited: number | null; agent: MockAcpAgent } {
  const toAgent = new PassThrough();
  const fromAgent = new PassThrough();
  const env = {
    MOCK_SPEED: '0',
    MOCK_STATE_DIR: mkdtempSync(path.join(os.tmpdir(), 'mock-agent-state-')),
    ...opts.env,
  };
  const client = makeClient(fromAgent, toAgent) as MockClient & {
    exited: number | null;
    agent: MockAcpAgent;
  };
  client.exited = null;
  client.agent = new MockAcpAgent({
    persona: personaFor(opts.as, opts.backend),
    input: toAgent,
    output: fromAgent,
    env,
    extensions,
    stderr: (s) => void client.stderr.push(s),
    exit: (code) => {
      client.exited = code;
      fromAgent.end();
    },
  });
  client.close = () => {
    client.agent.closeHubClients();
    toAgent.end();
    fromAgent.end();
  };
  return client;
}

/** A real child process, launched like the daemon does (`node mock-agent acp --as …`). */
export function startProcess(opts: StartOptions): MockClient {
  const args = ['--conditions=development', MOCK_AGENT_CLI, 'acp', '--as', opts.as];
  if (opts.backend) args.push('--backend', opts.backend);
  const child = spawn(process.execPath, args, {
    env: {
      ...process.env,
      MOCK_SPEED: '0',
      MOCK_STATE_DIR: mkdtempSync(path.join(os.tmpdir(), 'mock-agent-state-')),
      ...opts.env,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const client = makeClient(child.stdout, child.stdin);
  client.child = child;
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d: string) => client.stderr.push(d));
  client.close = () => child.kill();
  return client;
}

/** session/new mcpServers entry for `mock-agent fake-hub` (named like the real hub). */
export function fakeHubServer(env: Record<string, string> = {}) {
  return {
    name: HUB_MCP_NAME,
    command: process.execPath,
    args: ['--conditions=development', MOCK_AGENT_CLI, 'fake-hub'],
    env: Object.entries(env).map(([name, value]) => ({ name, value })),
  };
}
