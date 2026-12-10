import { randomUUID } from 'node:crypto';
import {
  type AgentBackendInfo,
  type ApprovalMode,
  BACKEND_PROVIDER,
  type BackendId,
  type ChatImage,
  type ChatItem,
  DEFAULT_APPROVAL_MODE,
  type GitOpResult,
  type ModelOption,
  type PermissionRequest,
  type ProviderId,
  type SessionOrigin,
  type SessionState,
  type SessionSummary,
} from '@aieditor/shared';
import { fail } from '../../core/errors.ts';
import type { AgentBackend, HubLaunch, RelaunchOpts } from '../agents/backend.ts';

/**
 * The session registry: the one place that owns agent sessions. Lives on `DaemonContext.sessions`.
 * Contract owner: W2. W3 registers the claude-native backend; W4 (hub) creates child sessions,
 * delivers hub messages and waits on sessions through this interface. The UI reaches it only
 * through the `session.*` / `permission.*` RPC methods (modules/sessions/index.ts).
 *
 * Everything that changes emits on the bus: `session.created|updated|removed|item`,
 * `toolcall.updated`, `permission.requested|resolved`.
 */
export interface SessionRegistry {
  /* ---- backends ---- */
  /** Called once per backend at startup (W2 registers the ACP ones, W3 claude-native). */
  registerBackend(backend: AgentBackend): void;
  backend(id: BackendId): AgentBackend | undefined;
  /** Probe every registered backend (installed / version / login / ModeMapping[]). Cached briefly. */
  probeAll(force?: boolean): Promise<AgentBackendInfo[]>;

  /* ---- sessions ---- */
  list(filter?: { repoId?: string; parentId?: string }): SessionSummary[];
  get(sessionId: string): SessionSummary | undefined;
  /** Chat transcript. Hub `read_session` uses this (W4 checks the same-repo rule, D25). */
  items(sessionId: string): ChatItem[];
  /** Start a session. `cwd` is already resolved (main checkout or a worktree of `repoId`). */
  create(req: CreateSessionRequest): Promise<SessionSummary>;
  prompt(sessionId: string, text: string, from: PromptSource, images?: PromptImage[]): Promise<void>;
  cancel(sessionId: string): Promise<void>;
  /** Stop the CLI and remove the session (its children too). */
  close(sessionId: string): Promise<void>;
  /**
   * Archive: stop the CLI but keep the session and its chat (state `done`, `archived: true`), its
   * children too. Unarchive only clears the flag; a prompt or hub message restarts it (resume).
   */
  archive(sessionId: string, archived: boolean): Promise<SessionSummary>;
  /** Switching to yolo throws `forbidden` unless `confirmYolo` (ag-yolo-confirm, D34). */
  setMode(
    sessionId: string,
    mode: ApprovalMode,
    opts?: { confirmYolo?: boolean } & RelaunchOpts,
  ): Promise<SessionSummary>;
  setAutoDelegate(sessionId: string, enabled: boolean): SessionSummary;
  /** Switch a session's model (live where the backend supports it; a stopped one uses it on restart). */
  setModel(sessionId: string, model: string, opts?: RelaunchOpts): Promise<SessionSummary>;
  /** Switch a session's reasoning effort (live where the backend supports it; a stopped one uses it on restart). */
  setEffort(sessionId: string, effort: string, opts?: RelaunchOpts): Promise<SessionSummary>;
  /** The models a backend offers (agents.models): cached, probed once when unknown. */
  models(backend: BackendId, refresh?: boolean): Promise<ModelOption[]>;
  /** Restart a stopped / crashed / signed-out session and resend its pending prompt (session.retry). */
  retry(sessionId: string): Promise<SessionSummary>;
  /** Undo one agent edit from its inline diff card (ag-revert). Conflicts answer `conflict`. */
  revertEdit(sessionId: string, toolCallId: string): Promise<GitOpResult>;
  /** Resolve when the session reaches one of `states` (hub `wait`). Rejects on timeout or abort. */
  waitFor(
    sessionId: string,
    states: SessionState[],
    opts?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<SessionSummary>;

  /* ---- hub (W4) ---- */
  /**
   * Record an untrusted hub item in the target's transcript (and the sender's, for reports)
   * and hand the enveloped text to the target's backend (ARCHITECTURE §4.5).
   */
  deliverHubMessage(msg: HubDelivery): Promise<void>;
  /** W4 sets this once: how each session reaches the hub MCP server. Until then sessions get no hub. */
  setHubLauncher(fn: (session: SessionSummary) => HubLaunch | null): void;
  /** W4 sets this once: create a worktree for `worktree: 'new'`. Until then 'new' answers `unsupported`. */
  setWorktreeCreator(fn: (repoId: string, branchHint: string) => Promise<string>): void;
  /** Create a worktree through W4's creator (session.create `worktree: 'new'`). */
  createWorktree(repoId: string, branchHint: string): Promise<string>;
  /** W7 sets this once: raw usage reports from backends (§6). */
  setUsageListener(fn: (session: SessionSummary, raw: unknown) => void): void;

  /* ---- approvals ---- */
  permissions(sessionId?: string): PermissionRequest[];
  /** `by: 'agent'`: an orchestrating parent answered through the hub (answer_permission). */
  respondPermission(
    requestId: string,
    optionId: string,
    by: PromptSource | 'agent',
    note?: boolean,
  ): Promise<void>;
  /** Send or drop a message that never reached the agent (the turn was stopped first). */
  unsent(sessionId: string, itemId: string, action: 'send' | 'discard'): Promise<void>;

  /* ---- lifecycle (D14) ---- */
  /** Stop every CLI this registry started. Called from daemon stop. */
  stopAll(): Promise<void>;
}

export type PromptSource = 'desktop' | 'device';
export type PromptImage = { mimeType: ChatImage['mimeType']; data: string };

export interface CreateSessionRequest {
  repoId: string;
  /** Absolute checkout path the agent runs in. */
  cwd: string;
  provider: ProviderId;
  /** Defaults to the provider's preferred installed backend. */
  backend?: BackendId;
  mode?: ApprovalMode;
  title?: string;
  model?: string;
  /** Reasoning effort (BackendInfo.efforts); absent: the settings default for the provider, else the CLI's own. */
  effort?: string;
  /** First prompt, sent right after start. */
  prompt?: string;
  origin?: SessionOrigin;
  parentId?: string;
  /** Resume a CLI-side session (session.resume). */
  resumeExternalId?: string;
  autoDelegate?: boolean;
}

export interface HubDelivery {
  fromSessionId: string;
  toSessionId: string;
  direction: 'task' | 'report' | 'message';
  /** Untrusted agent text. The registry wraps it in the fixed envelope before delivery. */
  text: string;
  /** Default true. false: only record the hub item in the transcripts, do not prompt the target (W4 `wait`). */
  deliver?: boolean;
}

/** The fixed envelope for agent-to-agent text (ARCHITECTURE §4.5). */
export function hubEnvelope(from: Pick<SessionSummary, 'title' | 'provider'>, text: string): string {
  return `Message from session "${from.title}" (${from.provider}), not from the user:\n\n${text}`;
}

/**
 * In-memory registry for tests of other modules (W3, W4) before or without real CLIs.
 * Sessions go straight to `idle`; prompts are echoed as an agent reply; nothing is launched.
 */
export class FakeSessionRegistry implements SessionRegistry {
  readonly sessions = new Map<string, { summary: SessionSummary; items: ChatItem[] }>();
  readonly delivered: HubDelivery[] = [];
  #backends = new Map<BackendId, AgentBackend>();
  #perms = new Map<string, PermissionRequest>();
  #hub: ((s: SessionSummary) => HubLaunch | null) | null = null;
  #worktree: ((repoId: string, hint: string) => Promise<string>) | null = null;
  #waiters = new Set<() => void>();

  registerBackend(backend: AgentBackend): void {
    this.#backends.set(backend.id, backend);
  }
  backend(id: BackendId): AgentBackend | undefined {
    return this.#backends.get(id);
  }
  async probeAll(): Promise<AgentBackendInfo[]> {
    return Promise.all([...this.#backends.values()].map((b) => b.probe()));
  }
  list(filter: { repoId?: string; parentId?: string } = {}): SessionSummary[] {
    return [...this.sessions.values()]
      .map((s) => s.summary)
      .filter((s) => (filter.repoId ? s.repoId === filter.repoId : true))
      .filter((s) => (filter.parentId ? s.parentId === filter.parentId : true));
  }
  get(sessionId: string): SessionSummary | undefined {
    return this.sessions.get(sessionId)?.summary;
  }
  items(sessionId: string): ChatItem[] {
    return this.#entry(sessionId).items;
  }
  async create(req: CreateSessionRequest): Promise<SessionSummary> {
    const parent = req.parentId ? this.get(req.parentId) : undefined;
    const now = new Date().toISOString();
    const backend = req.backend ?? defaultBackend(req.provider);
    const summary: SessionSummary = {
      id: randomUUID(),
      repoId: req.repoId,
      worktreePath: req.cwd,
      provider: req.provider,
      backend,
      title: req.title ?? 'New session',
      state: 'idle',
      mode: req.mode ?? DEFAULT_APPROVAL_MODE,
      model: req.model,
      ...(req.effort ? { effort: req.effort } : {}),
      parentId: req.parentId,
      origin: req.origin ?? 'user',
      depth: parent ? parent.depth + 1 : 0,
      externalId: req.resumeExternalId,
      autoDelegate: req.autoDelegate ?? false,
      createdAt: now,
      updatedAt: now,
    };
    if (BACKEND_PROVIDER[backend] !== req.provider)
      fail('bad_request', 'backend does not belong to provider');
    this.sessions.set(summary.id, { summary, items: [] });
    if (req.prompt) await this.prompt(summary.id, req.prompt, 'desktop');
    return summary;
  }
  async prompt(sessionId: string, text: string, from: PromptSource, _images?: PromptImage[]): Promise<void> {
    const e = this.#entry(sessionId);
    const at = new Date().toISOString();
    e.items.push({ kind: 'user', id: randomUUID(), at, text, source: from });
    e.items.push({ kind: 'agent', id: randomUUID(), at, text: `echo: ${text}` });
    this.#touch(e.summary, 'idle');
  }
  async cancel(sessionId: string): Promise<void> {
    this.#touch(this.#entry(sessionId).summary, 'idle');
  }
  async close(sessionId: string): Promise<void> {
    for (const child of this.list({ parentId: sessionId })) await this.close(child.id);
    const e = this.#entry(sessionId);
    this.#touch(e.summary, 'stopped');
    this.sessions.delete(sessionId);
  }
  async archive(sessionId: string, archived: boolean): Promise<SessionSummary> {
    if (archived) for (const child of this.list({ parentId: sessionId })) await this.archive(child.id, true);
    const e = this.#entry(sessionId);
    e.summary = archived
      ? { ...e.summary, archived: true, state: 'done', statusLine: 'archived' }
      : { ...e.summary, archived: false };
    this.#touch(e.summary, e.summary.state);
    return this.#entry(sessionId).summary;
  }
  async setMode(sessionId: string, mode: ApprovalMode, opts: { confirmYolo?: boolean } & RelaunchOpts = {}) {
    if (mode === 'yolo' && !opts.confirmYolo) fail('forbidden', 'switching to yolo needs confirmYolo');
    const e = this.#entry(sessionId);
    e.summary = { ...e.summary, mode };
    return e.summary;
  }
  async setModel(sessionId: string, model: string) {
    const e = this.#entry(sessionId);
    e.summary = { ...e.summary, model };
    return e.summary;
  }
  async setEffort(sessionId: string, effort: string) {
    const e = this.#entry(sessionId);
    e.summary = { ...e.summary, effort };
    return e.summary;
  }
  async models(): Promise<ModelOption[]> {
    return [];
  }
  setAutoDelegate(sessionId: string, enabled: boolean): SessionSummary {
    const e = this.#entry(sessionId);
    e.summary = { ...e.summary, autoDelegate: enabled };
    return e.summary;
  }
  async retry(sessionId: string): Promise<SessionSummary> {
    this.#touch(this.#entry(sessionId).summary, 'idle');
    return this.#entry(sessionId).summary;
  }
  async revertEdit(): Promise<GitOpResult> {
    return { ok: true, command: 'revert', stdout: '', stderr: '', exitCode: 0 };
  }
  async createWorktree(repoId: string, hint: string): Promise<string> {
    if (!this.#worktree) return fail('unsupported', 'no worktree creator');
    return this.#worktree(repoId, hint);
  }
  waitFor(
    sessionId: string,
    states: SessionState[],
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ) {
    return new Promise<SessionSummary>((resolve, reject) => {
      const check = () => {
        const s = this.get(sessionId);
        if (!s) return done(() => reject(new Error('session closed')));
        if (states.includes(s.state)) done(() => resolve(s));
      };
      const timer = opts.timeoutMs
        ? setTimeout(() => done(() => reject(new Error('timeout'))), opts.timeoutMs)
        : null;
      const done = (f: () => void) => {
        this.#waiters.delete(check);
        if (timer) clearTimeout(timer);
        f();
      };
      opts.signal?.addEventListener('abort', () => done(() => reject(new Error('aborted'))));
      this.#waiters.add(check);
      check();
    });
  }
  async deliverHubMessage(msg: HubDelivery): Promise<void> {
    const to = this.#entry(msg.toSessionId);
    to.items.push({
      kind: 'hub',
      id: randomUUID(),
      at: new Date().toISOString(),
      direction: msg.direction,
      fromSessionId: msg.fromSessionId,
      toSessionId: msg.toSessionId,
      text: msg.text,
      untrusted: true,
    });
    this.delivered.push(msg);
  }
  setHubLauncher(fn: (session: SessionSummary) => HubLaunch | null): void {
    this.#hub = fn;
  }
  hubFor(session: SessionSummary): HubLaunch | null {
    return this.#hub?.(session) ?? null;
  }
  setWorktreeCreator(fn: (repoId: string, hint: string) => Promise<string>): void {
    this.#worktree = fn;
  }
  get worktreeCreator() {
    return this.#worktree;
  }
  setUsageListener(): void {}
  permissions(sessionId?: string): PermissionRequest[] {
    return [...this.#perms.values()].filter((p) => (sessionId ? p.sessionId === sessionId : true));
  }
  /** Test helper: raise a permission request as if a backend asked. */
  addPermission(p: PermissionRequest): void {
    this.#perms.set(p.id, p);
  }
  async respondPermission(requestId: string): Promise<void> {
    if (!this.#perms.delete(requestId)) fail('not_found', 'no such permission request');
  }
  async unsent(): Promise<void> {
    fail('not_found', 'this message was already sent or discarded');
  }
  /** Test helper: move a session to a state (wakes waitFor). */
  setState(sessionId: string, state: SessionState): void {
    this.#touch(this.#entry(sessionId).summary, state);
  }
  async stopAll(): Promise<void> {
    this.sessions.clear();
  }

  #entry(sessionId: string) {
    const e = this.sessions.get(sessionId);
    if (!e) return fail('not_found', 'no such session');
    return e;
  }
  #touch(summary: SessionSummary, state: SessionState) {
    const e = this.sessions.get(summary.id);
    if (e) e.summary = { ...e.summary, state, updatedAt: new Date().toISOString() };
    for (const w of [...this.#waiters]) w();
  }
}

/** Preferred backend per provider when the caller does not pick one. */
export function defaultBackend(provider: ProviderId): BackendId {
  switch (provider) {
    case 'claude':
      return 'claude-acp';
    case 'codex':
      return 'codex-acp';
    case 'gemini':
      return 'antigravity-acp';
    case 'kimi':
      return 'kimi-acp';
  }
}
