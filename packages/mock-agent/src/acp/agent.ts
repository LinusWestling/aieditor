/**
 * `mock-agent acp --as <persona>`: a real ACP v1 agent over stdio (newline-delimited JSON-RPC).
 * Launched by the daemon exactly like codex-acp or `kimi acp`; only the command differs.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { Peer, RPC, RpcError } from '../jsonrpc.ts';
import type { ModeSemantic, Persona } from '../personas.ts';
import { findHubSpec, McpClient, type McpServerSpec } from '../scenario/mcpClient.ts';
import { pickScenario, type Step } from '../scenarios.ts';
import { Turn } from './runner.ts';
import { listRecords, loadRecord, newRecord, type SessionRecord, saveRecord, stateDir } from './session.ts';
import { Cancelled, type RunnerHost, type Target, type Update } from './turnTypes.ts';
import { usageFor } from './usage.ts';

export interface AcpAgentOptions {
  persona: Persona;
  input: Readable;
  output: Writable;
  env?: NodeJS.ProcessEnv;
  /** Extra step handlers (hub calls, failures): see extensions.ts. */
  extensions?: (agent: MockAcpAgent) => RunnerHost['extra'];
  /** Where the agent's stderr goes (crash scenario). Default: process.stderr. */
  stderr?: (text: string) => void;
  /** Called when the agent wants to exit (crash scenario). */
  exit?: (code: number) => void;
}

interface Running {
  ctrl: AbortController;
  done: Promise<unknown>;
}

const PROTOCOL_VERSION = 1;
const MINIMAX_PERMISSIONS = { default: 'ask', auto: 'auto', bypassPermissions: 'yolo' } as const;
const MINIMAX_EFFORTS = ['default', 'low', 'medium', 'high', 'xhigh', 'max'];

export class MockAcpAgent {
  readonly persona: Persona;
  readonly peer: Peer;
  readonly env: NodeJS.ProcessEnv;
  readonly speed: number;
  readonly dir: string;
  readonly exit: (code: number) => void;
  readonly stderr: (text: string) => void;
  initialized = false;
  clientSubagents = false;
  clientAuthTerminal = false;
  #sessions = new Map<string, SessionRecord>();
  #running = new Map<string, Running>();
  #hubClients = new Map<string, McpClient>();
  #hubSaved = new Map<string, Record<string, unknown>>();
  /** child id → cancel */
  #children = new Map<string, { parent: string; cancel: () => void }>();
  /** Every child id ever announced: requests addressed to one are refused with -32602. */
  #knownChildren = new Set<string>();
  #ids = 0;
  #minimaxPermission: keyof typeof MINIMAX_PERMISSIONS = 'default';
  #extra: RunnerHost['extra'];

  constructor(opts: AcpAgentOptions) {
    this.persona = opts.persona;
    this.env = opts.env ?? process.env;
    const speed = Number(this.env.MOCK_SPEED ?? '1');
    this.speed = Number.isFinite(speed) && speed >= 0 ? speed : 1;
    this.dir = stateDir(this.persona, this.env);
    this.exit = opts.exit ?? ((code) => process.exit(code));
    this.stderr = opts.stderr ?? ((s) => void process.stderr.write(s));
    this.peer = new Peer(opts.input, opts.output, {
      request: (m, p) => this.#request(m, (p ?? {}) as Record<string, unknown>),
      notification: (m, p) => this.#notification(m, (p ?? {}) as Record<string, unknown>),
    });
    this.#extra = opts.extensions?.(this);
  }

  hubClient(t: Target): McpClient | null {
    const spec = findHubSpec(t.rec.mcpServers);
    if (!spec) return null;
    let client = this.#hubClients.get(t.rec.id);
    if (!client) {
      const info = this.persona.agentInfo;
      client = new McpClient(spec, t.rec.cwd, { name: info.name, version: info.version });
      this.#hubClients.set(t.rec.id, client);
    }
    return client;
  }

  hubSavedResults(sessionId: string): Record<string, unknown> {
    let saved = this.#hubSaved.get(sessionId);
    if (!saved) {
      saved = {};
      this.#hubSaved.set(sessionId, saved);
    }
    return saved;
  }

  closeHubClients(): void {
    for (const client of this.#hubClients.values()) client.close();
    this.#hubClients.clear();
    this.#hubSaved.clear();
  }

  /* ---------------- auth state (expired login scenario) ---------------- */

  get #authFile(): string {
    return path.join(this.dir, 'auth-expired');
  }

  authenticated(): boolean {
    const forced = this.env.MOCK_AUTH;
    if (forced === 'expired' || forced === 'signed-out') return existsSync(path.join(this.dir, 'auth-ok'));
    return !existsSync(this.#authFile);
  }

  /** Mark the login as expired until a terminal login (`mock-agent acp --as x --login`) or authenticate. */
  expireLogin(): void {
    writeFileSync(this.#authFile, new Date().toISOString());
    rmSync(path.join(this.dir, 'auth-ok'), { force: true });
  }

  signIn(): void {
    rmSync(this.#authFile, { force: true });
    writeFileSync(path.join(this.dir, 'auth-ok'), new Date().toISOString());
  }

  /* ---------------- RunnerHost ---------------- */

  #host(): RunnerHost {
    return {
      persona: this.persona,
      speed: this.speed,
      clientSubagents: this.clientSubagents,
      send: (sessionId, update) => this.send(sessionId, update),
      request: (method, params) => this.peer.request(method, params),
      semantic: (rec) => this.semantic(rec),
      setMode: (rec, modeId) => this.setMode(rec, modeId),
      nextId: (prefix) => `${prefix}-${++this.#ids}`,
      registerChild: (parent, child, cancel) => {
        this.#children.set(child.id, { parent: parent.id, cancel });
        this.#knownChildren.add(child.id);
        parent.children ??= new Set();
        parent.children.add(child.id);
      },
      unregisterChild: (parent, childId) => {
        this.#children.delete(childId);
        parent.children?.delete(childId);
      },
      ...(this.#extra ? { extra: this.#extra } : {}),
    };
  }

  /** Send a session/update; updates for a root session are recorded for session/load replay. */
  send(sessionId: string, update: Update): void {
    this.peer.notify('session/update', { sessionId, update });
    this.#sessions.get(sessionId)?.history.push(update);
  }

  semantic(rec: SessionRecord): ModeSemantic {
    if (this.persona.provider === 'minimax' && rec.modeId === 'default')
      return MINIMAX_PERMISSIONS[this.#minimaxPermission];
    return this.persona.modes.find((m) => m.id === rec.modeId)?.semantic ?? 'ask';
  }

  setMode(rec: SessionRecord, modeId: string): void {
    rec.modeId = modeId;
    this.send(rec.id, { sessionUpdate: 'current_mode_update', currentModeId: modeId });
    this.send(rec.id, { sessionUpdate: 'config_option_update', configOptions: this.configOptions(rec) });
  }

  modes(rec: SessionRecord) {
    return {
      currentModeId: rec.modeId,
      availableModes: this.persona.modes.map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        ...(m.unverified ? { _meta: { unverified: true } } : {}),
      })),
    };
  }

  configOptions(rec: SessionRecord) {
    const minimax = this.persona.provider === 'minimax';
    return [
      minimax
        ? {
            id: 'permissionMode',
            name: 'Permission mode',
            category: '_permission',
            type: 'select',
            currentValue: this.#minimaxPermission,
            options: Object.keys(MINIMAX_PERMISSIONS).map((value) => ({ value, name: value })),
          }
        : {
            id: 'mode',
            name: 'Mode',
            category: 'mode',
            type: 'select',
            currentValue: rec.modeId,
            options: this.persona.modes.map((m) => ({
              value: m.id,
              name: m.name,
              description: m.description,
            })),
          },
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: rec.model,
        options: this.persona.models,
      },
      ...(minimax
        ? [
            {
              id: 'thinkingEffort',
              name: 'Thinking effort',
              category: 'thought_level',
              type: 'select',
              currentValue: rec.effort ?? 'default',
              options: MINIMAX_EFFORTS.map((value) => ({ value, name: value })),
            },
          ]
        : []),
    ];
  }

  #session(params: Record<string, unknown>): SessionRecord {
    const id = String(params.sessionId ?? '');
    if (this.#knownChildren.has(id))
      throw new RpcError(RPC.invalidParams, 'sub-agent sessions cannot be addressed directly', {
        sessionId: id,
      });
    const rec = this.#sessions.get(id);
    if (!rec) throw new RpcError(RPC.resourceNotFound, 'session not found', { sessionId: id });
    return rec;
  }

  #requireInit(): void {
    if (!this.initialized) throw new RpcError(RPC.invalidRequest, 'initialize first');
  }

  #requireAuth(): void {
    if (!this.authenticated())
      throw new RpcError(RPC.authRequired, 'Authentication required', {
        reason: 'login expired',
        authMethods: this.persona.authMethods.map((m) => m.id),
      });
  }

  #cwd(params: Record<string, unknown>): string {
    const cwd = String(params.cwd ?? '');
    if (!path.isAbsolute(cwd)) throw new RpcError(RPC.invalidParams, 'cwd must be an absolute path');
    if (!existsSync(cwd) || !statSync(cwd).isDirectory())
      throw new RpcError(RPC.invalidParams, `cwd does not exist: ${cwd}`);
    return cwd;
  }

  /* ---------------- requests ---------------- */

  async #request(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method !== 'initialize') this.#requireInit();
    switch (method) {
      case 'initialize':
        return this.#initialize(params);
      case 'authenticate': {
        const m = this.persona.authMethods.find((a) => a.id === params.methodId);
        if (!m) throw new RpcError(RPC.invalidParams, `unknown auth method ${String(params.methodId)}`);
        if (m.type === 'terminal')
          throw new RpcError(RPC.invalidParams, 'terminal auth methods are run by the client');
        this.signIn();
        this.peer.notify('auth/status_update', this.#authStatus());
        return {};
      }
      case 'logout':
        this.expireLogin();
        this.peer.notify('auth/status_update', this.#authStatus());
        return {};
      case 'auth/status':
        if (this.persona.provider === 'minimax')
          throw new RpcError(RPC.methodNotFound, 'auth/status not supported');
        return this.#authStatus();
      case 'session/new':
        return this.#newSession(params);
      case 'session/load':
        return this.#loadSession(params, true);
      case 'session/resume':
        if (!this.persona.sessionCaps.resume)
          throw new RpcError(RPC.methodNotFound, 'session/resume not supported');
        return this.#loadSession(params, false);
      case 'session/list': {
        if (!this.persona.sessionCaps.list)
          throw new RpcError(RPC.methodNotFound, 'session/list not supported');
        if (this.persona.provider === 'minimax') this.#requireAuth();
        const cwd = typeof params.cwd === 'string' ? params.cwd : undefined;
        return {
          sessions: listRecords(this.dir, cwd).map((r) => ({
            sessionId: r.id,
            cwd: r.cwd,
            title: r.title,
            updatedAt: r.updatedAt,
          })),
        };
      }
      case 'session/close': {
        if (!this.persona.sessionCaps.close)
          throw new RpcError(RPC.methodNotFound, 'session/close not supported');
        const id = String(params.sessionId ?? '');
        this.#running.get(id)?.ctrl.abort();
        this.#sessions.delete(id);
        return {};
      }
      case 'session/delete': {
        if (!this.persona.sessionCaps.delete)
          throw new RpcError(RPC.methodNotFound, 'session/delete not supported');
        const id = String(params.sessionId ?? '');
        this.#sessions.delete(id);
        if (/^[\w-]+$/.test(id)) rmSync(path.join(this.dir, `${id}.json`), { force: true });
        return {};
      }
      case 'session/set_mode': {
        const rec = this.#session(params);
        const modeId = String(params.modeId ?? '');
        if (!this.persona.modes.some((m) => m.id === modeId))
          throw new RpcError(
            RPC.invalidParams,
            `unknown mode "${modeId}" for ${this.persona.agentInfo.title}`,
            {
              availableModes: this.persona.modes.map((m) => m.id),
            },
          );
        this.setMode(rec, modeId);
        saveRecord(this.dir, rec);
        return {};
      }
      case 'session/set_config_option': {
        const rec = this.#session(params);
        const value = String(params.value ?? '');
        if (this.persona.provider === 'minimax' && params.configId === 'permissionMode') {
          if (!Object.hasOwn(MINIMAX_PERMISSIONS, value))
            throw new RpcError(RPC.invalidParams, `unknown permission mode "${value}"`);
          this.#minimaxPermission = value as keyof typeof MINIMAX_PERMISSIONS;
        } else if (this.persona.provider === 'minimax' && params.configId === 'thinkingEffort') {
          if (!MINIMAX_EFFORTS.includes(value))
            throw new RpcError(RPC.invalidParams, `unknown effort "${value}"`);
          rec.effort = value;
        } else if (params.configId === 'mode' && this.persona.provider !== 'minimax') {
          if (!this.persona.modes.some((m) => m.id === value))
            throw new RpcError(RPC.invalidParams, `unknown mode "${value}"`);
          this.setMode(rec, value);
        } else if (params.configId === 'model') {
          if (!this.persona.models.some((m) => m.value === value))
            throw new RpcError(RPC.invalidParams, `unknown model "${value}"`);
          rec.model = value;
        } else throw new RpcError(RPC.invalidParams, `unknown config option "${String(params.configId)}"`);
        saveRecord(this.dir, rec);
        return { configOptions: this.configOptions(rec) };
      }
      case 'session/prompt':
        return this.#prompt(params);
      default:
        throw new RpcError(RPC.methodNotFound, `method not found: ${method}`);
    }
  }

  #notification(method: string, params: Record<string, unknown>): void {
    if (method !== 'session/cancel') return;
    // QA: a CLI that ignores Stop (hung, or the turn never reached it).
    if (process.env.MOCK_IGNORE_CANCEL === '1') return;
    const id = String(params.sessionId ?? '');
    const child = this.#children.get(id);
    if (child) child.cancel();
    else this.#running.get(id)?.ctrl.abort();
  }

  #authStatus() {
    return this.authenticated()
      ? {
          state: 'authenticated',
          accounts: [{ label: `Mock ${this.persona.agentInfo.title}`, active: true }],
        }
      : { state: 'unauthenticated' };
  }

  #initialize(params: Record<string, unknown>) {
    const caps = (params.clientCapabilities ?? {}) as {
      subagents?: object | null;
      auth?: { terminal?: boolean };
    };
    this.clientSubagents = caps.subagents !== undefined && caps.subagents !== null;
    this.clientAuthTerminal = caps.auth?.terminal === true;
    this.initialized = true;
    const p = this.persona;
    const sc = p.sessionCaps;
    return {
      protocolVersion: PROTOCOL_VERSION,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: true, audio: false, embeddedContext: true },
        mcpCapabilities: { http: p.mcp.http, sse: p.mcp.sse },
        sessionCapabilities: {
          ...(sc.list ? { list: {} } : {}),
          ...(sc.resume ? { resume: {} } : {}),
          ...(sc.close ? { close: {} } : {}),
          ...(sc.delete ? { delete: {} } : {}),
        },
        ...(p.provider === 'minimax' ? {} : { auth: { status: {}, logout: {} } }),
      },
      agentInfo: p.agentInfo,
      // Terminal methods only when the client can run them (auth.terminal).
      authMethods: p.authMethods
        .filter((m) => m.type !== 'terminal' || this.clientAuthTerminal)
        .map((m) =>
          m.type === 'terminal'
            ? { id: m.id, name: m.name, description: m.description, type: 'terminal', args: m.args ?? [] }
            : { id: m.id, name: m.name, description: m.description },
        ),
      _meta: { mock: { provider: p.provider, backend: p.backend } },
    };
  }

  #newSession(params: Record<string, unknown>) {
    const cwd = this.#cwd(params);
    this.#requireAuth();
    const p = this.persona;
    const initial =
      p.provider === 'codex' && this.env.INITIAL_AGENT_MODE ? this.env.INITIAL_AGENT_MODE : p.defaultModeId;
    const rec = newRecord(p, `mock-${p.provider}-${randomUUID().slice(0, 8)}`, cwd, initial);
    rec.mcpServers = (params.mcpServers as McpServerSpec[] | undefined) ?? [];
    this.#sessions.set(rec.id, rec);
    saveRecord(this.dir, rec);
    // Usage arrives early so the strip has data before the first prompt.
    setTimeout(() => {
      const u = usageFor(p, rec);
      if (u) this.send(rec.id, u);
    }, 0);
    return { sessionId: rec.id, modes: this.modes(rec), configOptions: this.configOptions(rec) };
  }

  async #loadSession(params: Record<string, unknown>, replay: boolean) {
    const cwd = this.#cwd(params);
    this.#requireAuth();
    const id = String(params.sessionId ?? '');
    const rec = this.#sessions.get(id) ?? loadRecord(this.dir, id);
    if (!rec) throw new RpcError(RPC.resourceNotFound, 'session not found', { sessionId: id });
    rec.cwd = cwd;
    rec.mcpServers = (params.mcpServers as McpServerSpec[] | undefined) ?? rec.mcpServers;
    this.#sessions.set(rec.id, rec);
    if (replay) {
      const history = rec.history;
      rec.history = [];
      for (const u of history) this.send(rec.id, u);
    }
    return { modes: this.modes(rec), configOptions: this.configOptions(rec) };
  }

  async #prompt(params: Record<string, unknown>): Promise<{ stopReason: string }> {
    const rec = this.#session(params);
    if (this.#running.has(rec.id)) throw new RpcError(RPC.invalidRequest, 'a prompt is already running');
    this.#requireAuth();
    const blocks = (params.prompt ?? []) as { type: string; text?: string }[];
    const raw = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n');
    let picked: ReturnType<typeof pickScenario>;
    try {
      picked = pickScenario(raw, rec.turn, this.env);
    } catch (e) {
      throw new RpcError(RPC.invalidParams, e instanceof Error ? e.message : String(e));
    }
    const { scenario, text } = picked;
    rec.history.push({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
    if (rec.title === null) {
      rec.title =
        rec.turn === 0 && scenario.name !== 'chat' ? scenario.title : text.slice(0, 60) || scenario.title;
      this.send(rec.id, {
        sessionUpdate: 'session_info_update',
        title: rec.title,
        updatedAt: new Date().toISOString(),
      });
    }
    rec.turn++;
    const ctrl = new AbortController();
    const turn = new Turn(this.#host(), rec, ctrl.signal);
    const done = this.#runTurn(turn, scenario.steps, rec);
    this.#running.set(rec.id, { ctrl, done });
    try {
      return await done;
    } finally {
      this.#running.delete(rec.id);
      rec.updatedAt = new Date().toISOString();
      saveRecord(this.dir, rec);
    }
  }

  async #runTurn(turn: Turn, steps: Step[], rec: SessionRecord): Promise<{ stopReason: string }> {
    let stopReason = 'end_turn';
    try {
      await turn.run(steps);
    } catch (e) {
      if (e instanceof Cancelled) stopReason = 'cancelled';
      else throw e;
    } finally {
      // Every turn grows the context and, for API-key personas, the spend.
      rec.usage.contextUsed = Math.min(rec.usage.contextUsed + 6_000 + turn.stepsRun * 1_800, 190_000);
      rec.usage.costUsd += 0.004 + turn.stepsRun * 0.006;
      turn.emitUsage({ sessionId: rec.id, rec });
    }
    return { stopReason };
  }
}
