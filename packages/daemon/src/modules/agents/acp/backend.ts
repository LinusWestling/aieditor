import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  type AgentBackendInfo,
  APP_NAME,
  type ApprovalMode,
  BACKEND_PROVIDER,
  EFFORT_ID_RE,
  type ExternalSession,
  HARNESSES,
  HUB_MCP_NAME,
  harnessLogin,
  type LoginStatus,
  type ModelOption,
  type PermissionKind,
  type PermissionRequest,
  type SessionState,
} from '@aieditor/shared';
import { RpcFailure } from '../../../core/errors.ts';
import type { Logger } from '../../../core/log.ts';
import { isWithin } from '../../../core/paths.ts';
import type {
  AgentBackend,
  BackendSession,
  BackendSink,
  BackendStartOptions,
  EffortInfo,
  LaunchSpec,
  PromptImage,
  RelaunchOpts,
} from '../backend.ts';
import { JsonRpcError, JsonRpcPeer } from './jsonrpc.ts';
import { type AcpProfile, nativeMode } from './profiles.ts';
import { Transcript } from './transcript.ts';
import type {
  AcpAuthMethod,
  AcpAuthStatus,
  AcpConfigOption,
  AcpInitializeResult,
  AcpPermissionOutcome,
  AcpPermissionParams,
  AcpSessionSetup,
  AcpSessionUpdate,
} from './types.ts';

export interface AcpDeps {
  resolveLaunch: (backend: AcpProfile['backend']) => LaunchSpec | Promise<LaunchSpec>;
  log: Logger;
  appVersion: string;
  /** ms; tests shorten it. */
  timeouts?: {
    initialize?: number;
    kill?: number /** Wait for a pushed auth/status_update after an "unknown". */;
    authSettle?: number;
  };
  /** Env for probe / list processes (sessions get theirs from the registry). Default: ours minus CLAUDE*. */
  env?: () => Record<string, string>;
}

const STDERR_TAIL = 8 * 1024;

/** A started agent process with its JSON-RPC peer. */
class AgentProcess {
  readonly child: ChildProcess;
  readonly peer: JsonRpcPeer;
  stderr = '';
  exitCode: number | null = null;
  exitSignal: NodeJS.Signals | null = null;
  readonly exited: Promise<void>;
  #killMs: number;

  constructor(launch: LaunchSpec, cwd: string, env: Record<string, string>, log: Logger, killMs: number) {
    this.#killMs = killMs;
    this.child = spawn(launch.command, launch.args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      // Own process group on POSIX so close() also stops whatever the CLI started (D14).
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    this.peer = new JsonRpcPeer(
      this.child.stdout as NonNullable<ChildProcess['stdout']>,
      this.child.stdin as NonNullable<ChildProcess['stdin']>,
    );
    this.peer.onProtocolError = (d) => log.warn('acp protocol', { detail: d });
    this.child.stderr?.setEncoding('utf8');
    this.child.stderr?.on('data', (c: string) => {
      this.stderr = (this.stderr + c).slice(-STDERR_TAIL);
    });
    this.exited = new Promise((resolve) => {
      this.child.once('exit', (code, signal) => {
        this.exitCode = code;
        this.exitSignal = signal;
        this.peer.close(new Error(`agent exited (${code ?? signal})`));
        resolve();
      });
      this.child.once('error', (e) => {
        this.peer.close(e);
        resolve();
      });
    });
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null && this.child.pid !== undefined;
  }

  async kill(): Promise<void> {
    if (!this.running) return;
    this.#signal('SIGTERM');
    const t = setTimeout(() => this.#signal('SIGKILL'), this.#killMs);
    await this.exited;
    clearTimeout(t);
  }

  #signal(sig: NodeJS.Signals) {
    try {
      if (process.platform !== 'win32' && this.child.pid) process.kill(-this.child.pid, sig);
      else this.child.kill(sig);
    } catch {
      try {
        this.child.kill(sig);
      } catch {}
    }
  }

  /** Last lines of stderr for crash cards (ag-crash). */
  tail(lines = 6): string {
    return this.stderr.trimEnd().split('\n').slice(-lines).join('\n');
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

const authToLogin = (s: AcpAuthStatus | null): LoginStatus => {
  if (!s) return 'unknown';
  if (s.state === 'authenticated' || s.state === 'not_required') return 'signed-in';
  if (s.state === 'unauthenticated') return 'signed-out';
  return 'unknown';
};

const definite = (s: AcpAuthStatus | null | undefined): s is AcpAuthStatus =>
  !!s && (s.state === 'authenticated' || s.state === 'not_required' || s.state === 'unauthenticated');

function runCheck(argv: string[], env: NodeJS.ProcessEnv, ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    const [cmd, ...args] = argv;
    if (!cmd) return resolve(null);
    let out = '';
    const child = spawn(cmd, args, { cwd: os.tmpdir(), env, stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(() => {
      child.kill();
      resolve(null);
    }, ms);
    child.stdout?.setEncoding('utf8').on('data', (c: string) => {
      out += c;
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? out : null);
    });
  });
}

export function loginCommand(
  profile: AcpProfile,
  launch: LaunchSpec,
  methods: AcpAuthMethod[],
): string[] | undefined {
  const term = methods.find((m) => m.type === 'terminal');
  if (term) return [launch.command, ...launch.args, ...(term.args ?? [])];
  // No terminal auth method advertised: the harness registry's sign-in.
  return harnessLogin(profile.backend, launch);
}

/** One ACP backend (Claude API key, Codex, Gemini CLI, Antigravity, Kimi Code). */
export class AcpBackend implements AgentBackend {
  readonly id: AcpProfile['backend'];
  readonly profile: AcpProfile;
  readonly modelSwitch = true;
  readonly effortSwitch = true;
  #deps: AcpDeps;
  /** Effort levels the agent advertised in its last session/new (probe or live session). */
  #effortInfo: EffortInfo | undefined;

  constructor(profile: AcpProfile, deps: AcpDeps) {
    this.id = profile.backend;
    this.profile = profile;
    this.#deps = deps;
  }

  effortInfo(): EffortInfo | undefined {
    return this.#effortInfo;
  }

  /** @internal Remember what an agent advertised (the sessions call it). */
  /**
   * Effort levels a session reported. Models of one CLI can differ (Kimi Highspeed: on/max; its default
   * model: low/high/max), so the CLI's list is the union; a session asks its own model for the closest.
   */
  noteEfforts(info: EffortInfo): void {
    const prev = this.#effortInfo?.efforts ?? [];
    const all = [...new Set([...prev, ...info.efforts])];
    const rank = (e: string) => {
      const r = EFFORT_RANK.indexOf(e);
      return r < 0 ? EFFORT_RANK.length : r;
    };
    all.sort((a, b) => rank(a) - rank(b));
    this.#effortInfo = { ...this.#effortInfo, ...info, efforts: all };
  }

  async launch(): Promise<LaunchSpec> {
    return this.#deps.resolveLaunch(this.id);
  }

  #initParams() {
    return {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        subagents: {},
        // We run terminal sign-in methods ourselves (ag-login-term: W3's drawer, or copy the command).
        auth: { terminal: true },
      },
      // Honest client identity: Codex forwards it to OpenAI (research). The name comes only from APP_NAME.
      clientInfo: { name: APP_NAME, title: APP_NAME, version: this.#deps.appVersion },
    };
  }

  #spawn(launch: LaunchSpec, cwd: string, env: Record<string, string>): AgentProcess {
    return new AgentProcess(launch, cwd, env, this.#deps.log, this.#deps.timeouts?.kill ?? 3000);
  }

  async probe(): Promise<AgentBackendInfo> {
    const base: AgentBackendInfo = {
      backend: this.id,
      provider: BACKEND_PROVIDER[this.id],
      installed: false,
      login: { status: 'unknown', method: null },
      modes: this.profile.modes,
      capabilities: this.profile.capabilities,
    };
    let launch: LaunchSpec;
    try {
      launch = await this.launch();
    } catch {
      return base;
    }
    base.command = [launch.command, ...launch.args].join(' ');
    const proc = this.#spawn(launch, os.tmpdir(), {
      ...(this.#deps.env?.() ?? processEnv()),
      ...(launch.env ?? {}),
    });
    // A definite auth/status_update the agent sends on its own (Codex, after it has read its login).
    let pushed: AcpAuthStatus | null = null;
    let onPushed: (s: AcpAuthStatus) => void = () => {};
    const settled = new Promise<AcpAuthStatus | null>((res) => {
      onPushed = res;
      setTimeout(() => res(null), this.#deps.timeouts?.authSettle ?? 4000);
    });
    proc.peer.onNotification((m, p) => {
      if (m !== 'auth/status_update' || !definite(p as AcpAuthStatus)) return;
      pushed = p as AcpAuthStatus;
      onPushed(pushed);
    });
    try {
      const init = await withTimeout(
        proc.peer.request<AcpInitializeResult>('initialize', this.#initParams()),
        this.#deps.timeouts?.initialize ?? 15_000,
        'initialize',
      );
      base.installed = true;
      if (init.agentInfo?.version) base.version = init.agentInfo.version;
      let status: AcpAuthStatus | null = null;
      if (init.agentCapabilities?.auth?.status) {
        status = await withTimeout(
          proc.peer.request<AcpAuthStatus>('auth/status', {}),
          5000,
          'auth/status',
        ).catch(() => null);
        // Codex answers "unknown" until it has read its login, then sends auth/status_update (~1 s later).
        if (!definite(status ?? pushed)) status = launch.mock ? status : ((await settled) ?? status);
        else status = definite(status) ? status : pushed;
      } else {
        // No ACP auth/status (Kimi): the harness registry's own sign-in check, run on the same binary.
        const check = HARNESSES[this.profile.backend].loginCheck;
        const out = check
          ? await runCheck(
              [launch.command, ...check.args],
              { ...(this.#deps.env?.() ?? processEnv()), ...(launch.env ?? {}) },
              8000,
            )
          : null;
        if (check && out !== null)
          status = { state: check.signedIn.test(out) ? 'authenticated' : 'unauthenticated' };
      }
      const caps = init.agentCapabilities?.sessionCapabilities;
      base.capabilities = {
        ...this.profile.capabilities,
        resume: Boolean(caps?.resume || init.agentCapabilities?.loadSession),
        list: Boolean(caps?.list),
        fork: Boolean(caps?.fork),
      };
      const active = status?.accounts?.find((a) => a.active) ?? status?.accounts?.[0];
      // A mock without auth/status counts as signed in; one that answers is taken at its word (ag-login QA).
      const login = launch.mock && !status ? 'signed-in' : authToLogin(status);
      base.login = {
        status: login,
        // Codex signed in with ChatGPT is a subscription, not the profile's default API key.
        method:
          login !== 'signed-in'
            ? null
            : active && /chatgpt/i.test(active.label)
              ? 'subscription'
              : this.profile.loginMethod,
        ...(active && !launch.mock ? { plan: active.label } : {}),
      };
      const cmd = loginCommand(this.profile, launch, init.authMethods ?? []);
      if (cmd) base.loginCommand = cmd;
      if (launch.mock) base.mock = true;
    } catch (e) {
      // ENOENT → not installed; anything else → installed but broken.
      base.installed =
        proc.child.pid !== undefined && !(String(e).includes('ENOENT') || proc.exitCode === 127);
      if (base.installed) base.error = String((e as Error).message ?? e).slice(0, 300);
    } finally {
      await proc.kill();
    }
    return base;
  }

  /**
   * The models this CLI offers: one session/new in an empty scratch folder (the CLI may keep a record of
   * that empty session in its own history), then close. Null when it can't start one (e.g. signed out).
   */
  async models(): Promise<ModelOption[] | null> {
    const launch = await this.launch();
    const dir = await mkdtemp(path.join(os.tmpdir(), `${APP_NAME}-models-`));
    const proc = this.#spawn(launch, dir, { ...(this.#deps.env?.() ?? processEnv()), ...(launch.env ?? {}) });
    try {
      const init = await withTimeout(
        proc.peer.request<AcpInitializeResult>('initialize', this.#initParams()),
        this.#deps.timeouts?.initialize ?? 15_000,
        'initialize',
      );
      const setup = await withTimeout(
        proc.peer.request<AcpSessionSetup>('session/new', { cwd: dir, mcpServers: [] }),
        20_000,
        'session/new',
      );
      if (setup.sessionId && init.agentCapabilities?.sessionCapabilities?.close) {
        await withTimeout(
          proc.peer.request('session/close', { sessionId: setup.sessionId }),
          3000,
          'close',
        ).catch(() => {});
      }
      const eff = readEfforts(setup);
      if (eff) this.#effortInfo = eff;
      return readModels(setup).models;
    } catch (e) {
      this.#deps.log.info('models probe failed', { backend: this.id, error: String(e) });
      return null;
    } finally {
      await proc.kill();
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async listExternal(cwd: string): Promise<ExternalSession[]> {
    const launch = await this.launch();
    const proc = this.#spawn(launch, cwd, { ...(this.#deps.env?.() ?? processEnv()), ...(launch.env ?? {}) });
    try {
      const init = await withTimeout(
        proc.peer.request<AcpInitializeResult>('initialize', this.#initParams()),
        this.#deps.timeouts?.initialize ?? 15_000,
        'initialize',
      );
      if (!init.agentCapabilities?.sessionCapabilities?.list) return [];
      const out: ExternalSession[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 5; page++) {
        const res = await withTimeout(
          proc.peer.request<{
            sessions?: Array<{
              sessionId: string;
              cwd?: string;
              title?: string | null;
              updatedAt?: string | null;
            }>;
            nextCursor?: string | null;
          }>('session/list', cursor ? { cwd, cursor } : { cwd }),
          15_000,
          'session/list',
        );
        for (const s of res.sessions ?? []) {
          out.push({
            externalId: s.sessionId,
            backend: this.id,
            title: s.title || 'Untitled session',
            updatedAt: s.updatedAt ?? '',
            ...(s.cwd ? { cwd: s.cwd } : {}),
          });
        }
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      return out;
    } finally {
      await proc.kill();
    }
  }

  async start(opts: BackendStartOptions, sink: BackendSink): Promise<BackendSession> {
    const launch = await this.launch();
    const native = nativeMode(this.profile, opts.mode);
    const env: Record<string, string> = {
      ...opts.env,
      ...(launch.env ?? {}),
      ...(native && this.profile.launchModeEnv ? this.profile.launchModeEnv(native) : {}),
    };
    const proc = this.#spawn(launch, opts.cwd, env);
    const session = new AcpSession(this, proc, opts, sink, this.#deps.log);
    try {
      await session.open(this.#initParams(), this.#deps.timeouts?.initialize ?? 30_000);
    } catch (e) {
      session.abandon();
      await proc.kill();
      throw classifyStartError(e, proc);
    }
    return session;
  }
}

/** Models from session/new or an update: the `model` config option (ACP), else the unstable `models` field. */
export function readModels(setup: Pick<AcpSessionSetup, 'configOptions' | 'models'>): {
  models: ModelOption[];
  current?: string;
  configId?: string;
} {
  const opt = setup.configOptions?.find((o) => o.category === 'model' && o.type !== 'boolean');
  if (opt?.options) {
    const models = opt.options.flatMap((o) =>
      ('group' in o ? o.options : [o]).map((x) => ({ id: x.value, label: x.name ?? x.value })),
    );
    return {
      models,
      configId: opt.id,
      ...(typeof opt.currentValue === 'string' ? { current: opt.currentValue } : {}),
    };
  }
  const m = setup.models;
  if (m?.availableModels?.length) {
    return {
      models: m.availableModels.map((x) => ({ id: x.modelId, label: x.name ?? x.modelId })),
      ...(m.currentModelId ? { current: m.currentModelId } : {}),
    };
  }
  return { models: [] };
}

/** Effort names in rising order, across CLIs (Kimi's `on` sits between low and medium). */
const EFFORT_RANK = ['none', 'off', 'minimal', 'low', 'on', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/**
 * The level to ask for: the one asked when the model offers it, else the closest it does offer, the
 * cheaper one on a tie (never a silent jump to the most expensive). Unknown names stay as asked.
 */
export function nearestEffort(asked: string, offered: string[]): string {
  if (offered.length === 0 || offered.includes(asked)) return asked;
  const r = EFFORT_RANK.indexOf(asked);
  const ranked = offered.filter((o) => EFFORT_RANK.includes(o));
  if (r < 0 || ranked.length === 0) return asked;
  return ranked.reduce((best, o) => {
    const d = Math.abs(EFFORT_RANK.indexOf(o) - r);
    const bd = Math.abs(EFFORT_RANK.indexOf(best) - r);
    return d < bd || (d === bd && EFFORT_RANK.indexOf(o) < EFFORT_RANK.indexOf(best)) ? o : best;
  });
}

/**
 * Reasoning-effort levels from the `thought_level` config option (ACP's category for it). Whatever the agent
 * calls them, we pass its own values back; only values that look like plain ids are offered. Null: none.
 */
export function readEfforts(
  setup: Pick<AcpSessionSetup, 'configOptions'>,
): (EffortInfo & { configId: string; current?: string }) | null {
  const opt = setup.configOptions?.find((o) => o.category === 'thought_level' && o.type !== 'boolean');
  if (!opt?.options) return null;
  const efforts = opt.options
    .flatMap((o) => ('group' in o ? o.options : [o]).map((x) => x.value))
    .filter((v) => EFFORT_ID_RE.test(v));
  if (!efforts.length) return null;
  return {
    efforts,
    configId: opt.id,
    ...(typeof opt.currentValue === 'string' ? { current: opt.currentValue, default: opt.currentValue } : {}),
  };
}

function processEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    // Same rule as session children: a parent Claude session's vars never reach a CLI.
    if (v !== undefined && !k.startsWith('CLAUDE')) out[k] = v;
  }
  return out;
}

/** Turn a failed start into a typed error the registry shows (ag-login, ag-crash). */
function classifyStartError(e: unknown, proc: AgentProcess): RpcFailure {
  const kind = classify(e);
  const msg = e instanceof Error ? e.message : String(e);
  if (kind.code === 'auth-expired') return new RpcFailure('agent_failed', msg, { code: 'auth-expired' });
  if (String(msg).includes('ENOENT'))
    return new RpcFailure('unsupported', 'agent CLI not found', { code: 'not-installed' });
  return new RpcFailure('agent_failed', msg, { code: 'crashed', stderr: proc.tail() });
}

export interface ErrorClass {
  code: 'auth-expired' | 'rate-limited' | 'limit' | 'agent-error';
  retryAfterSec?: number;
  /** ISO time the used-up window resets, when the agent says (usage limit). */
  resetsAt?: string;
}

/** Sort an agent error into the failure screens: login (ag-login), 429 (ag-rate), used-up window (ag-limit). */
export function classify(e: unknown): ErrorClass {
  const msg = e instanceof Error ? e.message : String(e);
  const data = (e instanceof JsonRpcError ? e.data : undefined) as Record<string, unknown> | undefined;
  const code = e instanceof JsonRpcError ? e.code : undefined;
  const kind = typeof data?.kind === 'string' ? data.kind : typeof data?.type === 'string' ? data.type : '';
  // Signed in, but the plan lacks this model (Kimi: "Authentication required: Your current subscription does
  // not have access to …"). Not a login problem: signing in again cannot fix it, so show it as it is.
  if (
    /(subscription|plan) does not (have access|include)|not available (on|in) your (plan|subscription)|upgrade to (a )?higher[- ]tier/i.test(
      msg,
    )
  )
    return { code: 'agent-error' };
  if (
    kind === 'auth_required' ||
    code === -32000 ||
    /auth(entication)?[_ ]required|signed out|not logged in|expired|log ?in again|run `?\w+ login/i.test(msg)
  ) {
    return { code: 'auth-expired' };
  }
  const retry = Number(data?.retryAfter ?? data?.retry_after ?? data?.retryAfterSec);
  if (
    code === -32003 ||
    kind === 'quota' ||
    kind === 'usage_limit' ||
    /usage limit|quota (exceeded|reached)|limit reached/i.test(msg)
  ) {
    if (!(kind === 'rate_limit' || code === 429))
      return {
        code: 'limit',
        ...(retry > 0 ? { retryAfterSec: retry } : {}),
        ...(typeof data?.resetsAt === 'string' ? { resetsAt: data.resetsAt } : {}),
      };
  }
  if (
    kind === 'rate_limit' ||
    code === 429 ||
    /\b429\b|rate.?limit|RESOURCE_EXHAUSTED|too many requests/i.test(msg)
  ) {
    return { code: 'rate-limited', retryAfterSec: retry > 0 ? retry : 15 };
  }
  return { code: 'agent-error' };
}

const permKind = (call: AcpPermissionParams['toolCall'], cwd: string): PermissionKind => {
  const k = call.kind ?? '';
  const title = (call.title ?? '').toLowerCase();
  if (title.startsWith('mcp__') || title.includes(HUB_MCP_NAME)) return 'mcp';
  if (k === 'execute') return 'shell';
  if (k === 'fetch') return 'network';
  const outside = (call.locations ?? []).some((l) => path.isAbsolute(l.path) && !isWithin(cwd, l.path));
  if (outside) return 'outside-repo';
  if (k === 'edit' || k === 'delete' || k === 'move') return 'edit';
  return 'other';
};

function permDetail(call: AcpPermissionParams['toolCall'], cwd: string): PermissionRequest['detail'] {
  const raw = (call.rawInput ?? {}) as Record<string, unknown>;
  const d: PermissionRequest['detail'] = {};
  const cmd = raw.command ?? raw.cmd;
  if (typeof cmd === 'string') d.command = cmd;
  else if (Array.isArray(cmd)) d.command = cmd.map(String).join(' ');
  if (typeof raw.cwd === 'string') d.cwd = raw.cwd;
  else if (d.command) d.cwd = cwd;
  if (typeof raw.url === 'string') d.url = raw.url;
  const paths = (call.locations ?? []).map((l) =>
    isWithin(cwd, l.path) ? path.relative(cwd, l.path) : l.path,
  );
  if (paths.length) d.paths = paths;
  // Plan approval ("Ready to code?"): the card shows the CLI's own choices.
  if (call.kind === 'switch_mode') d.tool = 'switch_mode';
  return d;
}

type Turn = {
  text: string;
  images?: PromptImage[];
  resolve: () => void;
  reject: (e: unknown) => void;
  onStart?: () => void;
  waitForTurn?: boolean;
};

/** One live ACP session: the parent plus any sub-agent children the CLI starts. */
interface RateMeta {
  status?: number | string;
  retryAfterSec?: number;
  attempt?: number;
  maxAttempts?: number;
}

export class AcpSession implements BackendSession {
  #backend: AcpBackend;
  #proc: AgentProcess;
  #opts: BackendStartOptions;
  #sink: BackendSink;
  #log: Logger;
  #acpId = '';
  #init: AcpInitializeResult | null = null;
  #root!: Transcript;
  /** ACP session id → transcript (root + children). */
  #byAcp = new Map<string, Transcript>();
  #childCancel = new Set<string>();
  #pending = new Map<
    string,
    { resolve: (o: AcpPermissionOutcome) => void; t: Transcript; toolCallId?: string }
  >();
  #configOptions: AcpConfigOption[] = [];
  #modes: string[] = [];
  /** How this CLI switches model: a config option id, `set_model` (unstable `models` field), or not at all. */
  #modelVia: { configId: string } | 'set_model' | null = null;
  #model: string | undefined;
  /** The agent's `thought_level` config option id, when it has one. */
  #effortConfigId: string | undefined;
  #effort: string | undefined;
  #queue: Turn[] = [];
  #busy = false;
  #promptActive = false;
  #steering = false;
  #supportsSteering = false;
  #cancelCount = 0;
  /** Collecting the reply of a quiet usage command (HarnessSpec.usageCommand); null otherwise. */
  #usageReply: string | null = null;
  /** Replaying history: skip a past usage command and its reply. */
  #skipUsageReply = false;
  #closing = false;
  #replaying = false;
  /** auth/status_update said "unauthenticated" during the current turn. */
  #authLost = false;

  constructor(
    backend: AcpBackend,
    proc: AgentProcess,
    opts: BackendStartOptions,
    sink: BackendSink,
    log: Logger,
  ) {
    this.#backend = backend;
    this.#proc = proc;
    this.#opts = opts;
    this.#sink = sink;
    this.#log = log;
  }

  get externalId(): string {
    return this.#acpId;
  }

  /** Advertised native mode ids (modes or mode config option), for the registry's checks. */
  get advertisedModes(): string[] {
    return this.#modes;
  }

  async open(initParams: object, timeoutMs: number): Promise<void> {
    const peer = this.#proc.peer;
    peer.onNotification((m, p) => this.#onNotification(m, p));
    peer.onRequest((m, p) => this.#onRequest(m, p));
    void this.#proc.exited.then(() => this.#onExit());

    this.#init = await withTimeout(
      peer.request<AcpInitializeResult>('initialize', initParams),
      timeoutMs,
      'initialize',
    );
    this.#supportsSteering =
      this.#backend.id === 'codex-acp' && this.#init._meta?.steering?.supported === true;
    if (this.#init.protocolVersion !== 1)
      this.#log.warn('agent negotiated another ACP version', { v: this.#init.protocolVersion });

    const mcpServers = this.#opts.hub
      ? [
          {
            name: HUB_MCP_NAME,
            command: this.#opts.hub.command,
            args: this.#opts.hub.args,
            env: Object.entries(this.#opts.hub.env).map(([name, value]) => ({ name, value })),
          },
        ]
      : [];
    const caps = this.#init.agentCapabilities;
    let setup: AcpSessionSetup;
    const resumeId = this.#opts.resumeExternalId;
    if (resumeId) {
      this.#acpId = resumeId;
      this.#root = this.#transcript(resumeId, this.#opts.sessionId, this.#sink);
      const params = { sessionId: resumeId, cwd: this.#opts.cwd, mcpServers };
      if (this.#opts.replayHistory && caps?.loadSession) {
        this.#replaying = true;
        setup = await peer.request<AcpSessionSetup>('session/load', params);
        this.#root.endTurn();
        this.#replaying = false;
      } else if (caps?.sessionCapabilities?.resume) {
        setup = await peer.request<AcpSessionSetup>('session/resume', params);
      } else if (caps?.loadSession) {
        // Load replays history we already have: swallow the replay.
        this.#replaying = true;
        const mute = this.#root;
        this.#byAcp.delete(resumeId);
        setup = await peer.request<AcpSessionSetup>('session/load', params);
        this.#byAcp.set(resumeId, mute);
        this.#replaying = false;
      } else {
        throw new RpcFailure('unsupported', 'this CLI cannot resume sessions');
      }
    } else {
      setup = await peer.request<AcpSessionSetup>('session/new', { cwd: this.#opts.cwd, mcpServers });
      if (!setup.sessionId) throw new Error('agent returned no sessionId');
      this.#acpId = setup.sessionId;
      this.#root = this.#transcript(setup.sessionId, this.#opts.sessionId, this.#sink);
    }
    this.#sink.externalId(this.#acpId);
    this.#readSetup(setup);
    await this.setMode(this.#opts.mode, true);
    const want = this.#opts.model;
    if (want && want !== this.#model) {
      await this.setModel(want).catch((e: unknown) => {
        const why = e instanceof Error ? e.message : String(e);
        this.#sink.item(
          'append',
          sys(
            'warn',
            `Could not switch to model "${want}": ${why}. It runs on ${this.#model ?? 'its default'}.`,
            'model',
          ),
        );
      });
    }
    const asked = this.#opts.effort;
    const levels = readEfforts({ configOptions: this.#configOptions })?.efforts ?? [];
    const wantEffort = asked ? nearestEffort(asked, levels) : undefined;
    if (asked && wantEffort && wantEffort !== asked)
      this.#sink.item(
        'append',
        sys(
          'info',
          `This model has no effort "${asked}"; using "${wantEffort}", the closest it offers.`,
          'effort',
        ),
      );
    if (wantEffort && wantEffort !== this.#effort) {
      await this.setEffort(wantEffort).catch((e: unknown) => {
        const why = e instanceof Error ? e.message : String(e);
        this.#sink.item(
          'append',
          sys(
            'warn',
            `Could not set effort "${wantEffort}": ${why}. It runs on ${this.#effort ?? 'its default'}.`,
            'effort',
          ),
        );
      });
    }
    // The registry moves the session to idle, or straight into its first prompt.
  }

  #transcript(acpId: string, ourId: string, sink: BackendSink): Transcript {
    const t = new Transcript(ourId, this.#opts.cwd, sink);
    this.#byAcp.set(acpId, t);
    return t;
  }

  #readSetup(setup: AcpSessionSetup) {
    if (setup.configOptions) this.#configOptions = setup.configOptions;
    this.#readModel(setup);
    this.#readEffort(setup);
    const modeOpt = this.#configOptions.find((o) => o.category === 'mode' && o.type !== 'boolean');
    if (modeOpt?.options) {
      this.#modes = modeOpt.options.flatMap((o) =>
        'group' in o ? o.options.map((x) => x.value) : [o.value],
      );
    } else if (setup.modes?.availableModes) {
      this.#modes = setup.modes.availableModes.map((m) => m.id);
    }
  }

  /* ---------- prompts (serialized; hub messages queue behind the user's turn) ---------- */

  prompt(
    text: string,
    _from?: 'desktop' | 'device',
    hooks?: { onStart?: () => void; images?: PromptImage[] },
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      this.#queue.push({
        text,
        resolve,
        reject,
        ...(hooks?.onStart ? { onStart: hooks.onStart } : {}),
        ...(hooks?.images?.length ? { images: hooks.images } : {}),
      });
      void this.#drain();
    });
  }

  #promptBlocks(turn: Turn) {
    return [
      { type: 'text', text: turn.text },
      ...(turn.images ?? []).map((image) => ({ type: 'image', mimeType: image.mimeType, data: image.data })),
    ];
  }

  async #drain(): Promise<void> {
    if (this.#steering || this.#closing) return;
    if (this.#busy) {
      const first = this.#queue[0];
      if (
        first &&
        !first.waitForTurn &&
        this.#promptActive &&
        this.#supportsSteering &&
        !this.#pending.size
      ) {
        this.#queue.shift();
        await this.#steer(first);
      }
      return;
    }
    const turn = this.#queue.shift();
    if (!turn) return;
    this.#busy = true;
    this.#promptActive = true;
    turn.onStart?.();
    this.#sink.state('running', 'working');
    try {
      const res = await this.#proc.peer.request<{ stopReason?: string }>('session/prompt', {
        sessionId: this.#acpId,
        prompt: this.#promptBlocks(turn),
      });
      this.#root.endTurn();
      this.#resolvePending('cancelled');
      const stop = res?.stopReason ?? 'end_turn';
      if (stop === 'refusal') {
        this.#sink.item('append', sys('warn', 'The agent declined this request.', 'refusal'));
      } else if (stop === 'max_tokens' || stop === 'max_turn_requests') {
        this.#sink.item('append', sys('warn', `The agent stopped early (${stop.replace(/_/g, ' ')}).`, stop));
      }
      this.#sink.state('idle', stop === 'cancelled' ? 'stopped' : 'your turn');
      turn.resolve();
    } catch (e) {
      this.#root.endTurn();
      this.#resolvePending('cancelled');
      if (this.#proc.running && !this.#closing) {
        const c = this.#authLost ? { code: 'auth-expired' as const } : classify(e);
        this.#authLost = false;
        const msg = e instanceof Error ? e.message : String(e);
        const failure = Object.assign(new Error(msg), { failure: c });
        turn.reject(failure);
      } else turn.reject(e);
    } finally {
      this.#promptActive = false;
      if (!this.#queue.length && !this.#steering) await this.#readUsage();
      this.#busy = false;
      if (this.#queue.length) void this.#drain();
    }
  }

  /** ACP steering never starts a turn itself. The regular queue owns the idle fallback. */
  async #steer(turn: Turn): Promise<void> {
    const cancelCount = this.#cancelCount;
    this.#steering = true;
    const fallback = () => {
      if (this.#closing || !this.#proc.running) {
        turn.reject(new Error('agent exited'));
      } else if (cancelCount !== this.#cancelCount) {
        turn.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
      } else {
        turn.waitForTurn = true;
        this.#queue.unshift(turn);
      }
    };
    try {
      const result = await withTimeout(
        this.#proc.peer.request<{ outcome?: string }>('_session/steering', {
          sessionId: this.#acpId,
          prompt: this.#promptBlocks(turn),
          _meta: { steering: { idleBehavior: 'promptRequired' } },
        }),
        10_000,
        'steering',
      );
      if (result.outcome === 'injected') {
        turn.onStart?.();
        turn.resolve();
      } else if (result.outcome === 'promptRequired') {
        fallback();
      } else {
        throw new Error('The adapter could not confirm steering');
      }
    } catch (error) {
      if (error instanceof JsonRpcError && error.code === -32601) {
        this.#supportsSteering = false;
        fallback();
      } else {
        const message = error instanceof Error ? error.message : String(error);
        turn.reject(
          new RpcFailure('agent_failed', `Could not confirm Codex received the follow-up. ${message}`, {
            delivery: 'unconfirmed',
          }),
        );
      }
    } finally {
      this.#steering = false;
      void this.#drain();
    }
  }

  /** Context use for an agent without usage_update: its own usage command, run quietly between turns. */
  async #readUsage(): Promise<void> {
    const cmd = HARNESSES[this.#backend.id].usageCommand;
    if (!cmd || !this.#proc.running || this.#closing) return;
    this.#usageReply = '';
    try {
      await withTimeout(
        this.#proc.peer.request('session/prompt', {
          sessionId: this.#acpId,
          prompt: [{ type: 'text', text: cmd.prompt }],
        }),
        10_000,
        'usage',
      );
      const g = cmd.context.exec(this.#usageReply ?? '')?.groups;
      const used = Number(g?.used?.replace(/,/g, ''));
      const size = Number(g?.size?.replace(/,/g, ''));
      if (Number.isFinite(used) && size > 0) this.#sink.usage({ sessionUpdate: 'usage_update', used, size });
    } catch {
      // Best effort: no gauge this turn.
    } finally {
      this.#usageReply = null;
    }
  }

  async cancel(): Promise<void> {
    this.#cancelCount += 1;
    for (const t of this.#queue.splice(0))
      t.reject(Object.assign(new Error('cancelled'), { cancelled: true }));
    if (this.#busy && this.#root) this.#root.cancelling = true;
    this.#proc.peer.notify('session/cancel', { sessionId: this.#acpId });
    this.#resolvePending('cancelled');
  }

  /** Cancel one sub-agent child (only when it advertised cancel). */
  cancelChild(childAcpId: string): boolean {
    if (!this.#childCancel.has(childAcpId)) return false;
    this.#proc.peer.notify('session/cancel', { sessionId: childAcpId });
    return true;
  }

  async setMode(mode: ApprovalMode, init: boolean | RelaunchOpts = false): Promise<void> {
    const initial = init === true; // ACP switches in place: RelaunchOpts do not apply
    const native = nativeMode(this.#backend.profile, mode);
    if (!native) throw new RpcFailure('unsupported', `${this.#backend.id} has no ${mode} mode`);
    const modeOpt = this.#configOptions.find((o) => o.category === 'mode' && o.type !== 'boolean');
    if (this.#modes.length && !this.#modes.includes(native)) {
      if (initial) {
        this.#sink.item(
          'append',
          sys('warn', `This CLI did not offer mode "${native}"; it runs in its own default.`, 'mode'),
        );
        return;
      }
      throw new RpcFailure('unsupported', `this CLI version does not offer "${native}"`);
    }
    if (modeOpt) {
      if (modeOpt.currentValue === native) return;
      const res = await this.#proc.peer.request<{ configOptions?: AcpConfigOption[] }>(
        'session/set_config_option',
        {
          sessionId: this.#acpId,
          configId: modeOpt.id,
          value: native,
        },
      );
      if (res?.configOptions) {
        this.#configOptions = res.configOptions;
        const actual = res.configOptions.find((o) => o.id === modeOpt.id)?.currentValue;
        if (typeof actual === 'string' && actual !== native)
          throw new RpcFailure('conflict', `The agent kept approval mode "${actual}".`);
      }
      return;
    }
    if (this.#modes.length || !initial) {
      await this.#proc.peer.request('session/set_mode', { sessionId: this.#acpId, modeId: native });
    }
  }

  /** Report the CLI's model list and current model (session/new, config_option_update). */
  #readModel(setup: Pick<AcpSessionSetup, 'configOptions' | 'models'>) {
    const r = readModels(setup);
    if (!r.models.length) return;
    this.#modelVia = r.configId ? { configId: r.configId } : 'set_model';
    this.#model = r.current;
    this.#sink.info({ models: r.models, ...(r.current ? { model: r.current } : {}) });
  }

  /** Report the agent's effort levels and current one (session/new, config_option_update). */
  #readEffort(setup: Pick<AcpSessionSetup, 'configOptions'>) {
    const r = readEfforts(setup);
    if (!r) return;
    this.#effortConfigId = r.configId;
    this.#effort = r.current;
    this.#backend.noteEfforts({ efforts: r.efforts, ...(r.default ? { default: r.default } : {}) });
    this.#sink.info({ efforts: r.efforts, ...(r.current ? { effort: r.current } : {}) });
  }

  async setEffort(effort: string): Promise<void> {
    if (!this.#effortConfigId)
      throw new RpcFailure('unsupported', 'this CLI does not offer an effort choice over ACP');
    const res = await this.#proc.peer.request<{ configOptions?: AcpConfigOption[] }>(
      'session/set_config_option',
      { sessionId: this.#acpId, configId: this.#effortConfigId, value: effort },
    );
    if (res?.configOptions) this.#configOptions = res.configOptions;
    this.#effort = effort;
    this.#sink.info({ effort });
  }

  async setModel(model: string): Promise<void> {
    const via = this.#modelVia;
    if (!via) throw new RpcFailure('unsupported', 'this CLI does not offer a model choice over ACP');
    if (via === 'set_model') {
      await this.#proc.peer.request('session/set_model', { sessionId: this.#acpId, modelId: model });
    } else {
      const res = await this.#proc.peer.request<{ configOptions?: AcpConfigOption[] }>(
        'session/set_config_option',
        {
          sessionId: this.#acpId,
          configId: via.configId,
          value: model,
        },
      );
      if (res?.configOptions) {
        this.#configOptions = res.configOptions;
        // Effort levels can differ per model (Kimi Highspeed: on/max only).
        this.#readEffort({ configOptions: res.configOptions });
      }
    }
    this.#model = model;
    this.#sink.info({ model });
  }

  async respond(requestId: string, optionId: string): Promise<void> {
    const p = this.#pending.get(requestId);
    if (!p) throw new RpcFailure('not_found', 'no such permission request');
    this.#pending.delete(requestId);
    p.resolve({ outcome: { outcome: 'selected', optionId } });
    if (!this.#pending.size) this.#sink.state('running', 'working');
  }

  async deliverHubMessage(text: string): Promise<void> {
    // Already wrapped in the fixed envelope by the registry (ARCHITECTURE §4.5).
    void this.prompt(text).catch(() => {});
  }

  /** open() failed: the registry reports the start error, so the kill that follows is not a crash. */
  abandon(): void {
    this.#closing = true;
  }

  async close(): Promise<void> {
    this.#closing = true;
    this.#resolvePending('cancelled');
    if (this.#proc.running && this.#init?.agentCapabilities?.sessionCapabilities?.close) {
      await withTimeout(
        this.#proc.peer.request('session/close', { sessionId: this.#acpId }),
        2000,
        'close',
      ).catch(() => {});
    }
    await this.#proc.kill();
  }

  /* ---------- agent → client ---------- */

  #onNotification(method: string, params: unknown): void {
    if (method === 'session/update') {
      const p = params as { sessionId?: string; update?: AcpSessionUpdate };
      if (!p?.update || !p.sessionId) return;
      const t = this.#byAcp.get(p.sessionId);
      if (!t) return; // muted replay or unknown session
      this.#onUpdate(t, p.update);
      return;
    }
    if (method === 'auth/status_update') {
      const s = params as AcpAuthStatus;
      if (s?.state === 'unauthenticated') {
        // Mid-turn the failing prompt brings the sign-in card; only an idle sign-out needs its own line.
        if (this.#busy) this.#authLost = true;
        else this.#sink.item('append', sys('warn', 'The CLI reports it is signed out.', 'auth-expired'));
      }
    }
  }

  #onUpdate(t: Transcript, u: AcpSessionUpdate): void {
    switch (u.sessionUpdate) {
      case 'subagent_update': {
        const s = u as Extract<AcpSessionUpdate, { sessionUpdate: 'subagent_update'; title?: string | null }>;
        let child = this.#byAcp.get(s.sessionId);
        if (!child) {
          const childId = t.sink.subSession(s.sessionId, s.title || s.description || 'Sub-agent');
          child = this.#transcript(s.sessionId, childId, t.sink.childSink(childId));
        }
        if (s.capabilities !== undefined) {
          if (s.capabilities?.cancel) this.#childCancel.add(s.sessionId);
          else this.#childCancel.delete(s.sessionId);
        }
        if (s.state) {
          const st = s.state.state;
          const map: Record<string, SessionState> = {
            running: 'running',
            requires_action: 'waiting',
            idle: 'done',
          };
          const next = map[st] ?? 'running';
          if (st === 'idle') child.endTurn();
          const err = s.state.stopReason === 'error';
          child.sink.state(
            err ? 'error' : next,
            err ? (s.state.error?.message ?? 'failed') : s.title || undefined,
          );
        }
        return;
      }
      case 'session_message': {
        const m = u as { senderSessionId?: string | null; content?: unknown };
        const blocks = Array.isArray(m.content) ? m.content : m.content ? [m.content] : [];
        const text = blocks.map((b) => (b as { text?: string }).text ?? '').join('');
        if (text) t.sink.item('append', sys('info', text, 'subagent-message'));
        return;
      }
      case 'usage_update':
        t.sink.usage(u);
        return;
      case 'session_info_update': {
        const title = (u as { title?: string | null }).title;
        if (title && t === this.#root) t.sink.info({ title });
        return;
      }
      case 'config_option_update': {
        const opts = (u as { configOptions?: AcpConfigOption[] }).configOptions;
        if (opts && t === this.#root) {
          this.#configOptions = opts;
          this.#readModel({ configOptions: opts });
          this.#readEffort({ configOptions: opts });
        }
        return;
      }
      case 'current_mode_update': {
        const native = (u as { currentModeId?: string }).currentModeId;
        const row = this.#backend.profile.modes.find((m) => m.native === native);
        if (row && t === this.#root) t.sink.info({ mode: row.mode });
        return;
      }
      case 'agent_message_chunk': {
        if (this.#usageReply !== null && t === this.#root) {
          this.#usageReply += (u as { content?: { text?: string } }).content?.text ?? '';
          return;
        }
        if (this.#skipUsageReply && this.#replaying && t === this.#root) return;
        // A CLI retrying a 429 on its own says so on a message chunk (_meta.rateLimit); show ag-rate.
        const rl = (u as { _meta?: { rateLimit?: RateMeta } })._meta?.rateLimit;
        if (rl) {
          this.#rateNotice(t, u, rl);
          return;
        }
        if (this.#replaying && t === this.#root && !this.#opts.replayHistory) return;
        t.apply(u);
        return;
      }
      default:
        // The quiet usage command's own echo and updates never reach the chat.
        if (this.#usageReply !== null && t === this.#root) return;
        if (this.#replaying && t === this.#root && u.sessionUpdate === 'user_message_chunk') {
          const text = (u as { content?: { text?: string } }).content?.text?.trim();
          this.#skipUsageReply = !!text && text === HARNESSES[this.#backend.id].usageCommand?.prompt;
          if (this.#skipUsageReply) return;
        }
        if (this.#replaying && t === this.#root && !this.#opts.replayHistory) return;
        t.apply(u);
    }
  }

  #rateNotice(t: Transcript, u: AcpSessionUpdate, rl: RateMeta): void {
    if (this.#replaying) return;
    if (rl.status !== 429) {
      // "retrying now": the card stops counting down.
      t.sink.state('running');
      return;
    }
    const raw = (u as { content?: { text?: string } }).content?.text?.trim() || '429 Too Many Requests';
    const msg = raw.split('\n')[0] ?? raw;
    const sec = Math.max(1, Number(rl.retryAfterSec) || 15);
    const at = new Date(Date.now() + sec * 1000).toISOString();
    const attempt = rl.attempt && rl.maxAttempts ? ` · attempt ${rl.attempt} of ${rl.maxAttempts}` : '';
    t.sink.item('append', sys('warn', `${msg}\nretrying at ${at}${attempt} · cli retries`, 'rate-limited'));
    t.sink.state('waiting', `retrying in ${sec} s`);
  }

  async #onRequest(method: string, params: unknown): Promise<unknown> {
    if (method === 'session/request_permission') return this.#permission(params as AcpPermissionParams);
    // We declare no fs/terminal client capabilities (research: don't rely on them).
    throw new JsonRpcError(-32601, `method not supported by this client: ${method}`);
  }

  #permission(p: AcpPermissionParams): Promise<AcpPermissionOutcome> {
    const t = this.#byAcp.get(p.sessionId);
    if (!t || this.#closing) return Promise.resolve({ outcome: { outcome: 'cancelled' } });
    if (p.toolCall?.toolCallId) t.ensureTool(p.toolCall);
    const toolCallId = p.toolCall?.toolCallId;
    const known = toolCallId ? t.toolCall(toolCallId) : undefined;
    // The agent asking before it calls aieditor's own hub tools is a second prompt for what the hub
    // already asks about itself (spawn_session raises the spawn card, the rest only touch the user's
    // own sessions). Say yes here so the user answers once.
    if (known?.kind === 'hub' && known.title.toLowerCase().includes(HUB_MCP_NAME.toLowerCase())) {
      const yes =
        p.options?.find((o) => o.kind === 'allow_once') ?? p.options?.find((o) => o.kind === 'allow_always');
      if (yes) return Promise.resolve({ outcome: { outcome: 'selected', optionId: yes.optionId } });
    }
    t.awaitingPermission(toolCallId);
    const id = randomUUID();
    const req: Omit<PermissionRequest, 'sessionId'> = {
      id,
      ...(toolCallId ? { toolCallId } : {}),
      title: p.toolCall?.title || known?.title || 'Permission needed',
      kind: permKind({ ...p.toolCall, kind: p.toolCall?.kind ?? kindToAcp(known?.kind) }, this.#opts.cwd),
      detail: permDetail(p.toolCall ?? { toolCallId: '' }, this.#opts.cwd),
      options: (p.options ?? []).map((o) => ({ id: o.optionId, kind: o.kind, label: o.name })),
      source: 'acp',
      createdAt: new Date().toISOString(),
    };
    return new Promise((resolve) => {
      this.#pending.set(id, { resolve, t, ...(toolCallId ? { toolCallId } : {}) });
      t.sink.permission(req);
      t.sink.state('waiting', 'needs you');
    });
  }

  #resolvePending(outcome: 'cancelled') {
    for (const [id, p] of this.#pending) {
      p.resolve({ outcome: { outcome } });
      p.t.sink.permissionGone(id, 'cancelled');
    }
    this.#pending.clear();
  }

  #onExit(): void {
    this.#resolvePending('cancelled');
    for (const t of this.#queue.splice(0)) t.reject(new Error('agent exited'));
    if (this.#closing) return;
    const code =
      this.#proc.exitCode ?? (this.#proc.exitSignal === 'SIGKILL' ? 137 : this.#proc.exitSignal ? 143 : null);
    this.#root?.endTurn();
    this.#sink.exited(code, this.#proc.tail());
  }
}

const kindToAcp = (k: string | undefined): string | undefined => (k === 'hub' || k === 'agent' ? 'other' : k);

export function sys(level: 'info' | 'warn' | 'error', text: string, code?: string) {
  return {
    kind: 'system' as const,
    id: randomUUID(),
    at: new Date().toISOString(),
    level,
    text,
    ...(code ? { code } : {}),
  };
}
