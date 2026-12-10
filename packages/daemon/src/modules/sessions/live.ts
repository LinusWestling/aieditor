import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type AgentBackendInfo,
  type ApprovalMode,
  BACKEND_PROVIDER,
  type BackendId,
  type ChatItem,
  CLAUDE_MODEL_ALIASES,
  EFFORT_ID_RE,
  type GitOpResult,
  type ModelOption,
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  resolveDefaultMode,
  type SessionState,
  type SessionSummary,
  summarizeTools,
  type ToolCall,
} from '@aieditor/shared';
import { fail, RpcFailure } from '../../core/errors.ts';
import type { EventBus } from '../../core/events.ts';
import { readJson, writeJson } from '../../core/jsonFile.ts';
import type { Logger } from '../../core/log.ts';
import { isWithin, resolveInside } from '../../core/paths.ts';
import type { ErrorClass } from '../agents/acp/backend.ts';
import { reverseApply } from '../agents/acp/diff.ts';
import type {
  AgentBackend,
  PromptImage as BackendPromptImage,
  BackendSession,
  BackendSink,
  EffortInfo,
  HubLaunch,
  RelaunchOpts,
} from '../agents/backend.ts';
import { isSideQuestion } from '../agents/claude-native/gate.ts';
import {
  buildSubagentItems,
  locateSubagentFile,
  readSubagentFile,
  readSubagentMeta,
  subagentTitle,
} from '../agents/claude-native/subagent.ts';
import type { SettingsStore } from '../settings/store.ts';
import { removeImages, saveImages } from './images.ts';
import {
  type CreateSessionRequest,
  defaultBackend,
  type HubDelivery,
  hubEnvelope,
  type PromptImage,
  type PromptSource,
  type SessionRegistry,
} from './registry.ts';

const MAX_ITEMS = 5000;
const PROBE_TTL = 30_000;
/** How long Stop waits for the CLI to end its turn before shutting it down. */
const STOP_GRACE_MS = 5_000;
const SAVE_DELAY = 400;
const MAX_RATE_RETRIES = 5;

interface Persisted {
  summary: SessionSummary;
  items: ChatItem[];
  /** Prompt that failed (crash / sign-in / rate limit) or was queued while signed out. */
  pendingPrompt?: string;
  /** Image files saved with a prompt sent while the CLI was still starting; sent with that prompt. */
  pendingFiles?: BackendPromptImage[];
  /** Notes for the agent, prepended to the next prompt (e.g. "your edit was reverted"). */
  notes?: string[];
  /** Hub messages that arrived while the backend was starting (not persisted: they also land in notes on failure). */
  pendingHub?: { text: string; from: string }[];
  /** The user named this session; the CLI's own title (session_info_update) does not replace it. */
  userTitle?: boolean;
}

interface Entry extends Persisted {
  live?: BackendSession;
  /** The ACP child id when this is a CLI sub-agent (origin 'subagent'). */
  childExternalId?: string;
  starting?: Promise<void>;
  closing?: boolean;
  stopTimer?: NodeJS.Timeout | undefined;
  rate?: { attempt: number; timer: NodeJS.Timeout };
  /** Ids of items to replace in place. */
  index: Map<string, number>;
}

export interface LiveRegistryDeps {
  dataDir: string;
  bus: EventBus;
  log: Logger;
  settings: SettingsStore;
  /** Base env for agent children (CLAUDE* stripped). */
  env?: () => Record<string, string>;
  /** Claude Code's config dir, where sub-agent transcripts live (default `~/.claude`; tests point it elsewhere). */
  claudeDir?: string;
}

const now = () => new Date().toISOString();

function baseEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    // Never leak our own control vars or a parent Claude session's vars into agent CLIs.
    if (k.startsWith('CLAUDE') || k === 'CLAUDECODE') continue;
    out[k] = v;
  }
  return out;
}

/** Short title from the first prompt. */
export function titleFrom(prompt: string | undefined): string {
  const t = (prompt ?? '')
    .replace(/#scenario:\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t) return 'New session';
  const words = t.split(' ').slice(0, 7).join(' ');
  return words.length > 60 ? `${words.slice(0, 57)}…` : words;
}

/**
 * The live session registry (W2). Owns ids, transcripts, persistence in `<dataDir>/sessions/`,
 * the approval queue and mode switching. Backends only translate one CLI (agents/backend.ts).
 */
export class LiveSessionRegistry implements SessionRegistry {
  #deps: LiveRegistryDeps;
  #dir: string;
  #entries = new Map<string, Entry>();
  #backends = new Map<BackendId, AgentBackend>();
  #probe: { at: number; data: Promise<AgentBackendInfo[]> } | null = null;
  #perms = new Map<string, PermissionRequest>();
  #saveTimers = new Map<string, NodeJS.Timeout>();
  #writes = new Map<string, Promise<void>>();
  #hub: ((s: SessionSummary) => HubLaunch | null) | null = null;
  #worktree: ((repoId: string, hint: string) => Promise<string>) | null = null;
  #usage: ((s: SessionSummary, raw: unknown) => void) | null = null;
  #waiters = new Set<() => void>();

  constructor(deps: LiveRegistryDeps) {
    this.#deps = deps;
    this.#dir = path.join(deps.dataDir, 'sessions');
  }

  /* ---------------- persistence ---------------- */

  /** Load persisted sessions. Nothing runs after quit (D14): live states become `stopped`. */
  async load(): Promise<void> {
    await mkdir(this.#dir, { recursive: true, mode: 0o700 });
    const cached = await readJson<Partial<Record<BackendId, ModelOption[]>> | null>(this.#modelsFile, null);
    for (const [b, list] of Object.entries(cached ?? {}))
      if (Array.isArray(list)) this.#models.set(b as BackendId, list);
    for (const f of await readdir(this.#dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const p = await readJson<Persisted | null>(path.join(this.#dir, f), null);
        if (!p?.summary?.id) continue;
        const wasLive = ['starting', 'running', 'waiting'].includes(p.summary.state);
        // A queued restart does not survive the app: nothing is running to wait for any more.
        const saved: SessionSummary = p.summary.pendingRelaunch
          ? { ...p.summary, pendingRelaunch: undefined }
          : p.summary;
        const summary: SessionSummary = wasLive
          ? { ...saved, state: 'stopped', statusLine: 'app closed' }
          : saved;
        const e: Entry = { ...p, summary, index: new Map() };
        for (const [i, it] of e.items.entries()) e.index.set(it.id, i);
        // Tool calls that never finished were cut off by the quit.
        if (wasLive) this.#settleTools(e, false);
        else this.#syncRecent(e, false);
        // Not persisted, but a sub-agent's externalId is its agent id: its guards (no prompt, no model switch…) must survive a restart.
        if (summary.origin === 'subagent' && summary.externalId) e.childExternalId = summary.externalId;
        this.#entries.set(summary.id, e);
      } catch (err) {
        this.#deps.log.warn('could not read session file', { file: f, error: String(err) });
      }
    }
    // Sub-agents saved before their own transcript was followed: fill their chat in the background.
    void this.#backfillSubagents().catch((err) =>
      this.#deps.log.warn('sub-agent transcript backfill failed', { error: String(err) }),
    );
  }

  /**
   * Finished Claude sub-agents whose chat has no task prompt yet (saved by an older build, or the app
   * was closed mid-run) get their transcript from Claude's own sub-agent file. Items already there
   * (tool cards from hooks, the final report) are kept; the rest are merged by id, the timeline sorts by time.
   */
  async #backfillSubagents(): Promise<void> {
    for (const e of [...this.#entries.values()]) {
      const s = e.summary;
      if (s.origin !== 'subagent' || s.backend !== 'claude-native' || !s.externalId || !s.parentId) continue;
      if (['starting', 'running', 'waiting'].includes(s.state)) continue;
      const bare = !e.userTitle && !s.agentType;
      if (!bare && e.items.some((i) => i.kind === 'user')) continue;
      const parentSid = this.#entries.get(s.parentId)?.summary.externalId;
      if (!parentSid) continue;
      const file = await locateSubagentFile({
        root: this.#deps.claudeDir,
        parentSessionId: parentSid,
        agentId: s.externalId,
        agentType: s.agentType ?? s.title,
        createdAt: s.createdAt,
      });
      // Saved with the bare agent type as title: take the task description from Claude's meta.json.
      if (file && bare && !e.userTitle) {
        const meta = await readSubagentMeta(path.dirname(file), s.externalId);
        if (meta?.description && (meta.agentType === s.title || s.title === 'Sub-agent'))
          this.#update(e, {
            title: subagentTitle({ description: meta.description }),
            ...(meta.agentType ? { agentType: meta.agentType } : {}),
          });
      }
      if (e.items.some((i) => i.kind === 'user')) continue;
      const text = file ? await readSubagentFile(file) : null;
      if (!text) continue;
      const reports = new Set(
        e.items.filter((i) => i.kind === 'agent').map((i) => (i as { text: string }).text.trim()),
      );
      for (const it of buildSubagentItems(text, s.id, s.worktreePath)) {
        if (e.index.has(it.id)) continue;
        if (it.kind === 'agent' && reports.has(it.text.trim())) continue;
        this.#item(e, 'append', it);
      }
    }
  }

  #save(e: Entry, immediate = false): void {
    const id = e.summary.id;
    clearTimeout(this.#saveTimers.get(id));
    this.#saveTimers.delete(id);
    if (immediate) void this.#write(e);
    else
      this.#saveTimers.set(
        id,
        setTimeout(() => void this.#write(e), SAVE_DELAY),
      );
  }

  /** Writes per session are chained: writeJson's temp file must never be shared by two writes. */
  #write(e: Entry): Promise<void> {
    const id = e.summary.id;
    this.#saveTimers.delete(id);
    const prev = this.#writes.get(id) ?? Promise.resolve();
    const next = prev.then(async () => {
      if (!this.#entries.has(id)) return;
      const p: Persisted = { summary: e.summary, items: e.items };
      if (e.pendingPrompt) p.pendingPrompt = e.pendingPrompt;
      if (e.notes?.length) p.notes = e.notes;
      if (e.userTitle) p.userTitle = true;
      await writeJson(path.join(this.#dir, `${id}.json`), p).catch((err) =>
        this.#deps.log.error('saving session failed', { id, error: String(err) }),
      );
    });
    this.#writes.set(id, next);
    return next;
  }

  async #flush(): Promise<void> {
    for (const id of [...this.#saveTimers.keys()]) {
      clearTimeout(this.#saveTimers.get(id));
      const e = this.#entries.get(id);
      if (e) void this.#write(e);
    }
    await Promise.all(this.#writes.values());
  }

  /* ---------------- backends ---------------- */

  registerBackend(backend: AgentBackend): void {
    this.#backends.set(backend.id, backend);
    this.#probe = null;
  }

  backend(id: BackendId): AgentBackend | undefined {
    return this.#backends.get(id);
  }

  /* ---------------- models (composer picker, ag-new, session.setModel) ---------------- */

  #models = new Map<BackendId, ModelOption[]>();
  #modelProbes = new Map<BackendId, Promise<ModelOption[]>>();
  get #modelsFile() {
    return path.join(this.#deps.dataDir, 'agent-models.json');
  }

  /** Remember a backend's model list (from a probe or a live session) across restarts. */
  #rememberModels(id: BackendId, list: ModelOption[]): void {
    const prev = this.#models.get(id);
    if (prev && JSON.stringify(prev) === JSON.stringify(list)) return;
    this.#models.set(id, list);
    void writeJson(this.#modelsFile, Object.fromEntries(this.#models)).catch(() => {});
  }

  /** The models a backend offers: cached, else probed once (ACP session/new), Claude native: its aliases. */
  async models(id: BackendId, refresh = false): Promise<ModelOption[]> {
    const backend = this.#backends.get(id);
    if (!backend) return fail('unsupported', `backend ${id} is not available`);
    if (!backend.models) return id === 'claude-native' ? CLAUDE_MODEL_ALIASES : [];
    const probe = backend.models.bind(backend);
    const known = this.#models.get(id);
    // Models are cached on disk, effort levels only in memory: probe once per run to learn them.
    const needEfforts = Boolean(backend.effortInfo) && !this.#efforts.get(id) && !this.#effortProbed.has(id);
    if (known && !refresh && !needEfforts) return known;
    this.#effortProbed.add(id);
    let p = this.#modelProbes.get(id);
    if (!p) {
      p = probe()
        .then((list) => {
          if (list?.length) this.#rememberModels(id, list);
          const eff = backend.effortInfo?.();
          if (eff) this.#efforts.set(id, eff);
          return list ?? known ?? [];
        })
        .finally(() => this.#modelProbes.delete(id));
      this.#modelProbes.set(id, p);
    }
    return p;
  }

  /** Effort levels learned from ACP agents (probe or live session); Claude native has a static table. */
  #efforts = new Map<BackendId, EffortInfo>();
  #effortProbed = new Set<BackendId>();

  #withModels(info: AgentBackendInfo): AgentBackendInfo {
    const backend = this.#backends.get(info.backend);
    const eff = backend?.effortInfo?.() ?? this.#efforts.get(info.backend);
    const effort: Partial<AgentBackendInfo> = eff
      ? {
          efforts: eff.efforts,
          ...(eff.default ? { defaultEffort: eff.default } : {}),
          effortSwitch: Boolean(backend?.effortSwitch),
          ...(eff.unverified ? { effortsUnverified: true } : {}),
        }
      : {};
    const models =
      this.#models.get(info.backend) ??
      (backend && !backend.models && info.backend === 'claude-native' ? CLAUDE_MODEL_ALIASES : undefined);
    return { ...info, ...(models ? { models } : {}), ...effort, modelSwitch: Boolean(backend?.modelSwitch) };
  }

  async setModel(sessionId: string, model: string, opts: RelaunchOpts = {}): Promise<SessionSummary> {
    const e = this.#entry(sessionId);
    if (e.childExternalId) fail('unsupported', "a sub-agent uses its parent's model");
    if (e.summary.model === model) return e.summary;
    if (!e.live) {
      // Not running: used when it starts again (retry / resume).
      this.#update(e, { model });
      return e.summary;
    }
    if (!e.live.setModel) return fail('unsupported', 'this agent keeps its model for the whole session');
    await e.live.setModel(model, opts);
    // Queued behind running sub-agents: the model changes (and says so) when the CLI restarts.
    if (e.summary.pendingRelaunch?.reason !== 'model') this.#update(e, { model });
    return e.summary;
  }

  async setEffort(sessionId: string, effort: string, opts: RelaunchOpts = {}): Promise<SessionSummary> {
    const e = this.#entry(sessionId);
    if (e.childExternalId) fail('unsupported', "a sub-agent uses its parent's effort");
    if (!EFFORT_ID_RE.test(effort)) fail('bad_request', 'not an effort level');
    if (e.summary.effort === effort) return e.summary;
    const levels = await this.#effortLevels(e.summary.backend);
    if (levels && !levels.includes(effort))
      fail('bad_request', `${e.summary.backend} takes these effort levels: ${levels.join(', ')}`);
    if (!e.live) {
      // Not running: used when it starts again (retry / resume).
      this.#update(e, { effort });
      return e.summary;
    }
    if (!e.live.setEffort) return fail('unsupported', 'this agent keeps its effort for the whole session');
    await e.live.setEffort(effort, opts);
    if (e.summary.pendingRelaunch?.reason !== 'effort') this.#update(e, { effort });
    return e.summary;
  }

  /** Levels a backend takes, when known (static table or learned from the agent). */
  async #effortLevels(id: BackendId): Promise<string[] | undefined> {
    const b = this.#backends.get(id);
    return (b?.effortInfo?.() ?? this.#efforts.get(id))?.efforts;
  }

  async probeAll(force = false): Promise<AgentBackendInfo[]> {
    return (await this.#probeAll(force)).map((i) => this.#withModels(i));
  }

  #probeAll(force = false): Promise<AgentBackendInfo[]> {
    if (!force && this.#probe && Date.now() - this.#probe.at < PROBE_TTL) return this.#probe.data;
    const order = Object.values(PROVIDERS).flatMap((p) => p.backends);
    const data = Promise.all(
      [...this.#backends.values()]
        .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
        .map((b) =>
          b.probe().catch(
            (e): AgentBackendInfo => ({
              backend: b.id,
              provider: BACKEND_PROVIDER[b.id],
              installed: false,
              login: { status: 'unknown', method: null },
              modes: [],
              capabilities: { nestedSubagents: false, resume: false, list: false, fork: false, hub: false },
              error: String(e),
            }),
          ),
        ),
    );
    this.#probe = { at: Date.now(), data };
    return data;
  }

  async #info(id: BackendId): Promise<AgentBackendInfo | undefined> {
    return (await this.probeAll()).find((b) => b.backend === id);
  }

  /** Pick a backend for a provider: the first registered one that is installed and not signed out. */
  async #pickBackend(provider: ProviderId): Promise<BackendId> {
    const infos = await this.probeAll();
    const mine = infos.filter((i) => i.provider === provider);
    const ok =
      mine.find((i) => i.installed && i.login.status === 'signed-in') ??
      mine.find((i) => i.installed && i.login.status !== 'signed-out') ??
      mine.find((i) => i.installed);
    if (ok) return ok.backend;
    const fallback = defaultBackend(provider);
    if (this.#backends.has(fallback)) return fallback;
    return fail('unsupported', `${PROVIDERS[provider].label} is not installed`);
  }

  /* ---------------- queries ---------------- */

  list(filter: { repoId?: string; parentId?: string } = {}): SessionSummary[] {
    return [...this.#entries.values()]
      .map((e) => e.summary)
      .filter((s) => (filter.repoId ? s.repoId === filter.repoId : true))
      .filter((s) => (filter.parentId ? s.parentId === filter.parentId : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  get(sessionId: string): SessionSummary | undefined {
    return this.#entries.get(sessionId)?.summary;
  }

  items(sessionId: string): ChatItem[] {
    return this.#entry(sessionId).items;
  }

  #entry(sessionId: string): Entry {
    const e = this.#entries.get(sessionId);
    if (!e) return fail('not_found', 'no such session');
    return e;
  }

  /* ---------------- events ---------------- */

  #update(e: Entry, patch: Partial<SessionSummary>): void {
    if (e.stopTimer && patch.state) {
      if (patch.state === 'running' || patch.state === 'waiting') {
        patch = { ...patch, statusLine: 'stopping' };
      } else {
        clearTimeout(e.stopTimer);
        e.stopTimer = undefined;
      }
    }
    e.summary = { ...e.summary, ...patch, updatedAt: now() };
    this.#deps.bus.emit('session.updated', e.summary);
    this.#save(e);
    for (const w of [...this.#waiters]) w();
  }

  #item(e: Entry, op: 'append' | 'replace', item: ChatItem): void {
    const at = e.index.get(item.id);
    if (at !== undefined) {
      e.items[at] = item;
      op = 'replace';
    } else {
      e.items.push(item);
      e.index.set(item.id, e.items.length - 1);
      op = 'append';
      if (e.items.length > MAX_ITEMS) {
        e.items.splice(0, e.items.length - MAX_ITEMS);
        e.index = new Map(e.items.map((it, i) => [it.id, i]));
      }
    }
    this.#deps.bus.emit('session.item', { sessionId: e.summary.id, op, item });
    this.#save(e);
    if (item.kind === 'tool') this.#syncRecent(e);
  }

  /** Keep `recent` / `toolCount` (the sidebar's one-line command) in step with the transcript; emits only on change. */
  #syncRecent(e: Entry, emit = true): void {
    const { recent, total } = summarizeTools(e.items);
    const old = e.summary.recent;
    if (e.summary.toolCount === total && JSON.stringify(old ?? []) === JSON.stringify(recent)) return;
    if (emit) this.#update(e, { recent, toolCount: total });
    else e.summary = { ...e.summary, recent, toolCount: total };
  }

  #system(e: Entry, level: 'info' | 'warn' | 'error', text: string, code?: string): void {
    this.#item(e, 'append', {
      kind: 'system',
      id: randomUUID(),
      at: now(),
      level,
      text,
      ...(code ? { code } : {}),
    });
  }

  /** Mark running tool calls of a stopped session as cancelled. */
  #settleTools(e: Entry, notify = true): void {
    e.items.forEach((it, i) => {
      let item: ChatItem;
      if (it.kind === 'tool' && ['pending', 'running', 'awaiting-permission'].includes(it.toolCall.status)) {
        item = {
          ...it,
          toolCall: { ...it.toolCall, status: 'cancelled', endedAt: it.toolCall.endedAt ?? now() },
        };
      } else if (it.kind === 'agent' && it.streaming) {
        item = { ...it, streaming: false };
      } else return;
      e.items[i] = item;
      if (notify) this.#deps.bus.emit('session.item', { sessionId: e.summary.id, op: 'replace', item });
    });
    this.#syncRecent(e);
  }

  /* ---------------- sink: what a backend reports ---------------- */

  #sink(e: Entry): BackendSink {
    return {
      state: (state, statusLine) => {
        // Archived: late callbacks of the stopped CLI must not bring the session back to life.
        if (e.closing || e.summary.archived) return;
        this.#update(e, { state, statusLine });
      },
      item: (op, item) => this.#item(e, op, item),
      toolCall: (call: ToolCall) =>
        this.#deps.bus.emit('toolcall.updated', { ...call, sessionId: e.summary.id }),
      permission: (req) => {
        const full: PermissionRequest = { ...req, sessionId: e.summary.id };
        this.#perms.set(full.id, full);
        this.#deps.bus.emit('permission.requested', full);
      },
      permissionGone: (requestId, outcome) => {
        const p = this.#perms.get(requestId);
        if (!p) return;
        this.#perms.delete(requestId);
        this.#deps.bus.emit('permission.resolved', {
          requestId,
          sessionId: p.sessionId,
          outcome,
          by: outcome === 'answered-elsewhere' ? 'terminal' : 'agent',
        });
      },
      subSession: (childExternalId, title, extra) => this.#subSession(e, childExternalId, title, extra),
      childSink: (childId) => this.#sink(this.#entry(childId)),
      externalId: (id) => {
        if (e.summary.externalId !== id) this.#update(e, { externalId: id });
      },
      usage: (raw) => this.#usage?.(e.summary, raw),
      info: ({ title, mode, model, models, effort, efforts, pendingRelaunch }) => {
        if (e.closing) return;
        if (models?.length) this.#rememberModels(e.summary.backend, models);
        if (efforts?.length && !this.#backends.get(e.summary.backend)?.effortInfo?.())
          this.#efforts.set(e.summary.backend, { efforts });
        const patch: Partial<SessionSummary> = {};
        if (model && model !== e.summary.model) patch.model = model;
        if (effort && effort !== e.summary.effort) patch.effort = effort;
        if (title?.trim() && !e.userTitle && title.trim() !== e.summary.title)
          patch.title = title.trim().slice(0, 120);
        // The CLI switched itself (plan approved, …). Yolo only ever comes from the user's confirm.
        if (mode && mode !== e.summary.mode && mode !== 'yolo') patch.mode = mode;
        if (pendingRelaunch !== undefined) {
          if (pendingRelaunch) patch.pendingRelaunch = pendingRelaunch;
          else if (e.summary.pendingRelaunch) patch.pendingRelaunch = undefined;
        }
        if (Object.keys(patch).length) this.#update(e, patch);
      },
      exited: (code, error) => this.#exited(e, code, error),
    };
  }

  #subSession(
    parent: Entry,
    childExternalId: string,
    title: string,
    extra?: { agentType?: string; model?: string; effort?: string },
  ): string {
    const existing = [...this.#entries.values()].find(
      (x) => x.summary.parentId === parent.summary.id && x.childExternalId === childExternalId,
    );
    if (existing) return existing.summary.id;
    const t = now();
    const summary: SessionSummary = {
      id: randomUUID(),
      repoId: parent.summary.repoId,
      worktreePath: parent.summary.worktreePath,
      provider: parent.summary.provider,
      backend: parent.summary.backend,
      title,
      state: 'running',
      mode: parent.summary.mode,
      ...(extra?.model || parent.summary.model ? { model: extra?.model ?? parent.summary.model } : {}),
      ...(extra?.effort ? { effort: extra.effort } : {}),
      ...(extra?.agentType ? { agentType: extra.agentType } : {}),
      parentId: parent.summary.id,
      origin: 'subagent',
      depth: parent.summary.depth + 1,
      externalId: childExternalId,
      statusLine: 'own sub-agent',
      autoDelegate: false,
      createdAt: t,
      updatedAt: t,
    };
    const e: Entry = { summary, items: [], index: new Map(), childExternalId };
    this.#entries.set(summary.id, e);
    this.#deps.bus.emit('session.created', summary);
    this.#save(e);
    return summary.id;
  }

  #exited(e: Entry, code: number | null, error?: string): void {
    // The archive stopped this CLI on purpose (its exit can arrive after `closing` was cleared).
    if (e.summary.archived) return;
    e.live = undefined;
    if (e.closing) return;
    for (const p of this.permissions(e.summary.id)) this.#sink(e).permissionGone(p.id, 'cancelled');
    this.#settleTools(e);
    const label = PROVIDERS[e.summary.provider].label;
    this.#item(e, 'append', {
      kind: 'system',
      id: randomUUID(),
      at: now(),
      level: 'error',
      code: 'crashed',
      text: `${label} stopped unexpectedly${code !== null ? ` (exit ${code})` : ''}.${error ? `\n${error}` : ''}`,
    });
    this.#update(e, { state: 'error', statusLine: `stopped${code !== null ? ` · exit ${code}` : ''}` });
    this.#stopSubagents(e);
  }

  #stopSubagents(e: Entry): void {
    for (const child of this.list({ parentId: e.summary.id })) {
      const c = this.#entries.get(child.id);
      if (!c?.childExternalId) continue;
      if (!['done', 'error', 'stopped'].includes(child.state)) {
        this.#settleTools(c);
        this.#update(c, { state: 'stopped', statusLine: 'parent stopped' });
      }
      this.#stopSubagents(c);
    }
  }

  /* ---------------- lifecycle ---------------- */

  async create(req: CreateSessionRequest): Promise<SessionSummary> {
    const backendId = req.backend ?? (await this.#pickBackend(req.provider));
    if (BACKEND_PROVIDER[backendId] !== req.provider)
      fail('bad_request', 'backend does not belong to provider');
    const backend = this.#backends.get(backendId);
    if (!backend) return fail('unsupported', `backend ${backendId} is not available yet`);
    const settings = this.#deps.settings.get();
    const mode = req.mode ?? resolveDefaultMode(settings, backendId);
    const info = await this.#info(backendId);
    const row = info?.modes.find((m) => m.mode === mode);
    if (row && row.native === null) fail('unsupported', row.note ?? `${backendId} has no ${mode} mode`);
    // An effort the agent never offered is refused up front; the settings default is only a preference.
    const levels = await this.#effortLevels(backendId);
    if (req.effort && levels && !levels.includes(req.effort))
      fail('bad_request', `${backendId} takes these effort levels: ${levels.join(', ')}`);
    const preferred = settings.defaultEfforts?.[req.provider];
    const effort =
      req.effort ?? (preferred && (!levels || levels.includes(preferred)) ? preferred : undefined);
    const parent = req.parentId ? this.#entry(req.parentId) : undefined;
    const t = now();
    const summary: SessionSummary = {
      id: randomUUID(),
      repoId: req.repoId,
      worktreePath: req.cwd,
      provider: req.provider,
      backend: backendId,
      title: req.title?.trim() || titleFrom(req.prompt),
      state: 'starting',
      mode,
      ...(req.model ? { model: req.model } : {}),
      ...(effort ? { effort } : {}),
      ...(req.parentId ? { parentId: req.parentId } : {}),
      origin: req.origin ?? 'user',
      depth: parent ? parent.summary.depth + 1 : 0,
      ...(req.resumeExternalId ? { externalId: req.resumeExternalId } : {}),
      statusLine: 'starting',
      autoDelegate: req.autoDelegate ?? false,
      createdAt: t,
      updatedAt: t,
    };
    const e: Entry = {
      summary,
      items: [],
      index: new Map(),
      ...(req.title?.trim() ? { userTitle: true } : {}),
    };
    this.#entries.set(summary.id, e);
    this.#deps.bus.emit('session.created', summary);
    if (mode === 'yolo')
      this.#system(e, 'warn', 'This session runs in Yolo: no approval prompts.', 'yolo-on');
    if (req.prompt) {
      this.#item(e, 'append', { kind: 'user', id: randomUUID(), at: t, text: req.prompt, source: 'desktop' });
      e.pendingPrompt = req.prompt;
    }
    this.#save(e, true);
    // Start in the background: the RPC returns at once and the UI follows session.* events.
    e.starting = this.#start(e, req.resumeExternalId, Boolean(req.resumeExternalId)).finally(() => {
      e.starting = undefined;
    });
    return summary;
  }

  async #start(e: Entry, resumeExternalId?: string, replayHistory = false): Promise<void> {
    const backend = this.#backends.get(e.summary.backend);
    if (!backend) {
      this.#system(e, 'error', `Backend ${e.summary.backend} is not available.`, 'unavailable');
      this.#update(e, { state: 'error', statusLine: 'unavailable' });
      return;
    }
    // Starting again (a prompt, a hub message, Retry) takes a session out of the archive.
    if (e.summary.archived) {
      const { archived: _drop, ...rest } = e.summary;
      e.summary = rest;
    }
    this.#update(e, { state: 'starting', statusLine: resumeExternalId ? 'resuming' : 'starting' });
    try {
      const live = await backend.start(
        {
          sessionId: e.summary.id,
          cwd: e.summary.worktreePath,
          mode: e.summary.mode,
          ...(e.summary.model ? { model: e.summary.model } : {}),
          ...(e.summary.effort ? { effort: e.summary.effort } : {}),
          ...(resumeExternalId ? { resumeExternalId, replayHistory } : {}),
          hub: this.#hub?.(e.summary) ?? null,
          env: (this.#deps.env ?? baseEnv)(),
        },
        this.#sink(e),
      );
      if (e.closing) {
        await live.close();
        return;
      }
      e.live = live;
      const text = e.pendingPrompt;
      if (text) {
        e.pendingPrompt = undefined;
        const files = e.pendingFiles;
        e.pendingFiles = undefined;
        this.#save(e);
        this.#runPrompt(e, text, 'desktop', false, undefined, files);
      } else if (!['waiting', 'running'].includes(e.summary.state)) {
        this.#update(e, { state: 'idle', statusLine: 'your turn' });
      }
      for (const m of e.pendingHub?.splice(0) ?? []) {
        await live.deliverHubMessage(m.text, m.from).catch((err: unknown) => {
          this.#system(e, 'error', `A hub message could not be delivered: ${String(err)}`, 'hub-failed');
        });
      }
    } catch (err) {
      // Not delivered: keep hub messages for the next prompt or resume.
      const held = e.pendingHub?.splice(0) ?? [];
      if (held.length) {
        e.notes = [...(e.notes ?? []), ...held.map((m) => m.text)];
        this.#save(e);
      }
      const data =
        err instanceof RpcFailure ? (err.data as { code?: string; stderr?: string } | undefined) : undefined;
      const msg = err instanceof Error ? err.message : String(err);
      if (data?.code === 'auth-expired') this.#signedOut(e, msg);
      else {
        this.#system(
          e,
          'error',
          `${PROVIDERS[e.summary.provider].label} could not start: ${msg}${data?.stderr ? `\n${data.stderr}` : ''}`,
          data?.code === 'not-installed' ? 'not-installed' : 'crashed',
        );
        this.#update(e, { state: 'error', statusLine: 'could not start' });
      }
    }
  }

  #signedOut(e: Entry, msg: string): void {
    // Still signed out after a retry (nothing new in between): update that card instead of stacking another.
    const last = e.items.at(-1);
    if (last?.kind === 'system' && last.code === 'auth-expired') {
      this.#item(e, 'replace', { ...last, at: now(), text: `${msg}\nStill signed out after the retry.` });
    } else this.#system(e, 'warn', msg, 'auth-expired');
    this.#update(e, { state: 'error', statusLine: 'signed out' });
  }

  async prompt(sessionId: string, text: string, from: PromptSource, images?: PromptImage[]): Promise<void> {
    const e = this.#entry(sessionId);
    if (e.childExternalId) fail('unsupported', 'a sub-agent cannot be prompted; message its parent');
    // Sent during a running step: the CLI picks it up when the step ends; the chat labels it "Queued".
    const queued = Boolean(e.live) && (e.summary.state === 'running' || e.summary.state === 'waiting');
    // A session created without a prompt (the draft sent images separately) is titled by its first message.
    if (!e.userTitle && e.summary.title === 'New session' && !e.items.some((i) => i.kind === 'user')) {
      const t = titleFrom(text);
      if (t !== 'New session') this.#update(e, { title: t });
    }
    const id = randomUUID();
    const saved = images?.length ? await saveImages(this.#deps.dataDir, sessionId, images) : undefined;
    this.#item(e, 'append', {
      kind: 'user',
      id,
      at: now(),
      text,
      source: from,
      ...(saved?.refs.length ? { images: saved.refs } : {}),
      ...(queued ? { delivery: 'queued' as const } : {}),
    });
    if (!e.live) {
      // Not running: keep the message; signed-out sessions send it after sign-in (ag-login).
      e.pendingPrompt = text;
      if (saved?.files.length) e.pendingFiles = saved.files;
      this.#save(e);
      if (e.summary.statusLine === 'signed out' || e.starting) return;
      await this.retry(sessionId);
      return;
    }
    this.#runPrompt(e, text, from, false, queued ? id : undefined, saved?.files);
  }

  /** Record what the backend knows about a queued message. */
  #deliver(e: Entry, itemId: string, delivery: 'sent' | 'not-sent' | 'unconfirmed'): void {
    const at = e.index.get(itemId);
    const it = at === undefined ? undefined : e.items[at];
    if (it?.kind !== 'user' || it.delivery !== 'queued') return;
    this.#item(e, 'replace', { ...it, delivery, ...(delivery === 'sent' ? { sentAt: now() } : {}) });
  }

  /** session.unsent: send or drop a message that was never delivered because the user stopped the turn. */
  async unsent(sessionId: string, itemId: string, action: 'send' | 'discard'): Promise<void> {
    const e = this.#entry(sessionId);
    const at = e.index.get(itemId);
    const it = at === undefined ? undefined : e.items[at];
    if (it?.kind !== 'user' || it.delivery !== 'not-sent')
      return fail('not_found', 'this message was already sent or discarded');
    if (action === 'discard') {
      this.#item(e, 'replace', { ...it, delivery: 'discarded' });
      return;
    }
    const queued = Boolean(e.live) && (e.summary.state === 'running' || e.summary.state === 'waiting');
    this.#item(e, 'replace', {
      ...it,
      ...(queued ? { delivery: 'queued' as const } : { delivery: 'sent' as const, sentAt: now() }),
    });
    if (!e.live) {
      e.pendingPrompt = it.text;
      this.#save(e);
      if (e.summary.statusLine === 'signed out' || e.starting) return;
      await this.retry(sessionId);
      return;
    }
    this.#runPrompt(e, it.text, it.source, false, queued ? it.id : undefined);
  }

  /** Send a prompt to the live backend without awaiting the turn; failures land in the transcript. */
  #runPrompt(
    e: Entry,
    text: string,
    from: PromptSource,
    isRetry: boolean,
    queuedId?: string,
    images?: BackendPromptImage[],
  ): void {
    const live = e.live;
    if (!live) return;
    let waiting = queuedId;
    const started = () => {
      if (waiting) this.#deliver(e, waiting, 'sent');
      waiting = undefined;
    };
    const sideQuestion =
      e.summary.backend === 'claude-native' && !images?.length && isSideQuestion(text.trim());
    const notes = !sideQuestion && e.notes?.length ? `${e.notes.join('\n')}\n\n` : '';
    if (notes) {
      e.notes = [];
      this.#save(e);
    }
    if (!isRetry && e.rate) {
      clearTimeout(e.rate.timer);
      e.rate = undefined;
    }
    live.prompt(notes + text, from, { onStart: started, ...(images?.length ? { images } : {}) }).then(
      () => {
        started();
        if (e.rate && !isRetry) e.rate = undefined;
        if (isRetry && e.rate) {
          clearTimeout(e.rate.timer);
          e.rate = undefined;
        }
      },
      (err: Error & { failure?: ErrorClass; cancelled?: boolean }) => {
        if (err.cancelled && waiting) {
          // Stopped before the CLI ever saw it: say so and offer Send / Discard (never lose it silently).
          this.#deliver(e, waiting, 'not-sent');
          return;
        }
        if (err.cancelled || e.closing || !e.live) return;
        const delivery =
          err instanceof RpcFailure
            ? (err.data as { gate?: string; delivery?: string } | undefined)
            : undefined;
        if (delivery?.gate || delivery?.delivery === 'unconfirmed') {
          const canRetry = err instanceof RpcFailure && err.code === 'conflict';
          if (waiting) this.#deliver(e, waiting, canRetry ? 'not-sent' : 'unconfirmed');
          this.#system(e, 'error', err.message, canRetry ? 'prompt-not-sent' : 'prompt-delivery-error');
          return;
        }
        started();
        const f = err.failure ?? { code: 'agent-error' };
        if (f.code === 'auth-expired') {
          e.pendingPrompt = text;
          void live.close().catch(() => {});
          e.live = undefined;
          this.#signedOut(e, err.message);
          return;
        }
        if (f.code === 'rate-limited') {
          const attempt = (e.rate?.attempt ?? 0) + 1;
          if (e.rate) clearTimeout(e.rate.timer);
          if (attempt > MAX_RATE_RETRIES) {
            e.rate = undefined;
            e.pendingPrompt = text;
            this.#system(
              e,
              'error',
              `${err.message}\nGave up after ${MAX_RATE_RETRIES} attempts.`,
              'rate-limited-final',
            );
            this.#update(e, { state: 'error', statusLine: 'rate limited' });
            return;
          }
          const secs = f.retryAfterSec ?? 15;
          const retryAt = new Date(Date.now() + secs * 1000).toISOString();
          this.#item(e, 'append', {
            kind: 'system',
            id: `rate-${e.summary.id}`,
            at: now(),
            level: 'warn',
            code: 'rate-limited',
            text: `${err.message}\nretrying at ${retryAt} · attempt ${attempt} of ${MAX_RATE_RETRIES}`,
          });
          this.#update(e, { state: 'waiting', statusLine: `retrying in ${secs} s` });
          e.pendingPrompt = text;
          e.rate = {
            attempt,
            timer: setTimeout(() => {
              if (!e.live || e.closing) return;
              e.pendingPrompt = undefined;
              this.#runPrompt(e, text, from, true);
            }, secs * 1000),
          };
          this.#save(e);
          return;
        }
        if (f.code === 'limit') {
          // The usage strip shows the limit banner (with the CLI's own message and the reset time).
          this.#usage?.(e.summary, {
            limitHit: {
              message: err.message,
              ...(f.resetsAt
                ? { resetsAt: f.resetsAt }
                : f.retryAfterSec
                  ? { retryAfter: f.retryAfterSec }
                  : {}),
            },
          });
          e.pendingPrompt = text;
          this.#system(e, 'error', err.message, 'limit');
          this.#update(e, { state: 'error', statusLine: 'limit reached' });
          return;
        }
        const report = () => {
          // The process died meanwhile: the crash card (#exited) already explains it.
          if (e.live !== live || e.closing) return;
          this.#system(e, 'error', err.message, 'agent-error');
          this.#update(e, { state: 'idle', statusLine: 'error · your turn' });
        };
        // stdout closes a moment before the exit event; give the crash path a chance to win.
        if (/closed stdout|connection closed/i.test(err.message)) setTimeout(report, 500);
        else report();
      },
    );
  }

  /** session.retry: restart a stopped / crashed / signed-out session and resend the pending prompt. */
  async retry(sessionId: string): Promise<SessionSummary> {
    const e = this.#entry(sessionId);
    if (e.childExternalId) fail('unsupported', 'sub-agents are resumed with their parent');
    if (e.rate && e.live) {
      clearTimeout(e.rate.timer);
      const text = e.pendingPrompt;
      e.pendingPrompt = undefined;
      if (text) this.#runPrompt(e, text, 'desktop', true);
      return e.summary;
    }
    if (e.live) {
      const text = e.pendingPrompt;
      if (text) {
        e.pendingPrompt = undefined;
        this.#runPrompt(e, text, 'desktop', false);
      }
      return e.summary;
    }
    if (e.starting) {
      await e.starting;
      return e.summary;
    }
    const info = await this.#info(e.summary.backend);
    const canResume = Boolean(e.summary.externalId && info?.capabilities.resume);
    if (e.summary.externalId && !canResume) {
      this.#system(
        e,
        'info',
        'This CLI cannot resume sessions: started a fresh one. Earlier context is not loaded.',
      );
    }
    e.starting = this.#start(e, canResume ? e.summary.externalId : undefined).finally(() => {
      e.starting = undefined;
    });
    await e.starting;
    return e.summary;
  }

  async cancel(sessionId: string): Promise<void> {
    const e = this.#entry(sessionId);
    if (e.rate) {
      clearTimeout(e.rate.timer);
      e.rate = undefined;
      e.pendingPrompt = undefined;
      this.#update(e, { state: 'idle', statusLine: 'stopped' });
    }
    if (e.childExternalId) {
      const parent = e.summary.parentId ? this.#entries.get(e.summary.parentId) : undefined;
      if (!parent?.live?.cancelChild?.(e.childExternalId))
        fail('unsupported', 'this sub-agent cannot be cancelled on its own');
      return;
    }
    if (!e.live) {
      // Nothing to cancel but still shown as working (a turn that never reached the CLI): stop showing it.
      if (e.summary.state === 'running' || e.summary.state === 'waiting')
        this.#update(e, { state: 'idle', statusLine: 'stopped' });
      return;
    }
    const live = e.live;
    const busy = e.summary.state === 'running' || e.summary.state === 'waiting';
    if (!busy) {
      await live.cancel().catch(() => {});
      return;
    }
    if (e.stopTimer) return;

    // Arm the deadline before contacting the CLI. An idle/terminal state clears it for the next turn.
    e.stopTimer = setTimeout(() => {
      if (e.live !== live || e.closing) {
        e.stopTimer = undefined;
        return;
      }
      e.live = undefined;
      void live.close().catch(() => {});
      this.#settleTools(e);
      this.#stopSubagents(e);
      this.#system(
        e,
        'warn',
        `${PROVIDERS[e.summary.provider].label} did not stop, so it was shut down. Your next message starts it again.`,
        'stop-forced',
      );
      this.#update(e, { state: 'idle', statusLine: 'stopped' });
    }, STOP_GRACE_MS).unref();
    this.#update(e, { statusLine: 'stopping' });
    this.#system(e, 'info', 'You requested to stop this turn.', 'stopped');
    void live.cancel().catch(() => {});
  }

  async close(sessionId: string): Promise<void> {
    const e = this.#entry(sessionId);
    for (const child of this.list({ parentId: sessionId })) await this.close(child.id).catch(() => {});
    e.closing = true;
    if (e.rate) clearTimeout(e.rate.timer);
    for (const p of this.permissions(sessionId)) {
      this.#perms.delete(p.id);
      this.#deps.bus.emit('permission.resolved', {
        requestId: p.id,
        sessionId,
        outcome: 'cancelled',
        by: 'daemon',
      });
    }
    const live = e.live;
    e.live = undefined;
    await live?.close().catch((err) => this.#deps.log.warn('close failed', { error: String(err) }));
    this.#entries.delete(sessionId);
    clearTimeout(this.#saveTimers.get(sessionId));
    this.#saveTimers.delete(sessionId);
    await this.#writes.get(sessionId);
    this.#writes.delete(sessionId);
    await unlink(path.join(this.#dir, `${sessionId}.json`)).catch(() => {});
    await removeImages(this.#deps.dataDir, sessionId).catch(() => {});
    this.#deps.bus.emit('session.removed', { sessionId });
    for (const w of [...this.#waiters]) w();
  }

  async archive(sessionId: string, archived: boolean): Promise<SessionSummary> {
    const e = this.#entry(sessionId);
    if (!archived) {
      if (!e.summary.archived) return e.summary;
      const { archived: _drop, ...rest } = e.summary;
      e.summary = rest;
      this.#update(e, { statusLine: e.live ? e.summary.statusLine : 'unarchived' });
      return e.summary;
    }
    for (const child of this.list({ parentId: sessionId }))
      await this.archive(child.id, true).catch(() => {});
    if (e.summary.archived) return e.summary;
    if (e.rate) {
      clearTimeout(e.rate.timer);
      e.rate = undefined;
    }
    for (const p of this.permissions(sessionId)) {
      this.#perms.delete(p.id);
      this.#deps.bus.emit('permission.resolved', {
        requestId: p.id,
        sessionId,
        outcome: 'cancelled',
        by: 'daemon',
      });
    }
    // CLI sub-agents have no process of their own: their root's CLI is stopped above or stays as is.
    const live = e.live;
    if (live) {
      // `closing` keeps the exit from reading as a crash; the entry stays.
      e.closing = true;
      e.live = undefined;
      await live.close().catch((err) => this.#deps.log.warn('archive: close failed', { error: String(err) }));
      e.closing = false;
    }
    this.#settleTools(e);
    this.#update(e, { archived: true, state: 'done', statusLine: 'archived' });
    return e.summary;
  }

  async setMode(
    sessionId: string,
    mode: ApprovalMode,
    opts: { confirmYolo?: boolean } & RelaunchOpts = {},
  ): Promise<SessionSummary> {
    const e = this.#entry(sessionId);
    if (mode === 'yolo' && !opts.confirmYolo) fail('forbidden', 'switching to yolo needs confirmYolo');
    if (e.childExternalId) fail('unsupported', "a sub-agent follows its parent's mode");
    // A starting backend already captured its launch mode. Wait until it can apply this change.
    if (e.starting) await e.starting;
    if (e.summary.mode === mode && !(opts.force && e.summary.pendingRelaunch?.reason === 'mode'))
      return e.summary;
    const info = await this.#info(e.summary.backend);
    const row = info?.modes.find((m) => m.mode === mode);
    if (row && row.native === null) fail('unsupported', row.note ?? 'mode not available for this agent');
    if (e.live) await e.live.setMode(mode, opts);
    const prev = e.summary.mode;
    this.#update(e, { mode });
    if (mode === 'yolo') this.#system(e, 'warn', 'You switched this session to Yolo.', 'yolo-on');
    else if (prev === 'yolo') this.#system(e, 'info', 'You switched this session out of Yolo.', 'yolo-off');
    for (const c of this.list({ parentId: sessionId })) {
      const ce = this.#entries.get(c.id);
      if (ce?.childExternalId) this.#update(ce, { mode });
    }
    return e.summary;
  }

  setAutoDelegate(sessionId: string, enabled: boolean): SessionSummary {
    const e = this.#entry(sessionId);
    this.#update(e, { autoDelegate: enabled });
    return e.summary;
  }

  waitFor(
    sessionId: string,
    states: SessionState[],
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SessionSummary> {
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const done = (f: () => void) => {
        this.#waiters.delete(check);
        if (timer) clearTimeout(timer);
        f();
      };
      const check = () => {
        const s = this.get(sessionId);
        if (!s) return done(() => reject(new RpcFailure('not_found', 'session closed')));
        if (states.includes(s.state)) done(() => resolve(s));
      };
      if (opts.timeoutMs)
        timer = setTimeout(() => done(() => reject(new RpcFailure('conflict', 'timeout'))), opts.timeoutMs);
      opts.signal?.addEventListener(
        'abort',
        () => done(() => reject(new RpcFailure('conflict', 'aborted'))),
        {
          once: true,
        },
      );
      this.#waiters.add(check);
      check();
    });
  }

  /* ---------------- hub hooks ---------------- */

  async deliverHubMessage(msg: HubDelivery): Promise<void> {
    const to = this.#entry(msg.toSessionId);
    const from = this.#entry(msg.fromSessionId);
    const item: ChatItem = {
      kind: 'hub',
      id: randomUUID(),
      at: now(),
      direction: msg.direction,
      fromSessionId: msg.fromSessionId,
      toSessionId: msg.toSessionId,
      text: msg.text,
      untrusted: true,
    };
    this.#item(to, 'append', item);
    if (msg.direction === 'report' || msg.direction === 'task')
      this.#item(from, 'append', { ...item, id: randomUUID() });
    this.#deps.bus.emit('hub.message', {
      id: item.id,
      fromSessionId: msg.fromSessionId,
      toSessionId: msg.toSessionId,
      kind: msg.direction,
      text: msg.text,
      at: item.at,
    });
    if (msg.deliver === false) return;
    const text = hubEnvelope(from.summary, msg.text);
    if (to.live) await to.live.deliverHubMessage(text, msg.fromSessionId);
    else if (to.starting) {
      // Hub children start without a prompt and get their task this way: send it once the backend is up.
      to.pendingHub = [...(to.pendingHub ?? []), { text, from: msg.fromSessionId }];
    } else if (to.summary.archived && !to.childExternalId) {
      // A finished, archived child got a follow-up: bring it back (resume) and hand it the message.
      to.pendingHub = [...(to.pendingHub ?? []), { text, from: msg.fromSessionId }];
      void this.retry(to.summary.id).catch((err: unknown) =>
        this.#deps.log.warn('could not restart archived session', { id: to.summary.id, error: String(err) }),
      );
    } else {
      to.notes = [...(to.notes ?? []), text];
      this.#save(to);
    }
  }

  setHubLauncher(fn: (session: SessionSummary) => HubLaunch | null): void {
    this.#hub = fn;
  }

  setWorktreeCreator(fn: (repoId: string, branchHint: string) => Promise<string>): void {
    this.#worktree = fn;
  }

  /** For session.create `worktree: 'new'`. */
  async createWorktree(repoId: string, hint: string): Promise<string> {
    if (!this.#worktree) return fail('unsupported', 'new worktrees arrive with the hub/worktrees workstream');
    return this.#worktree(repoId, hint);
  }

  setUsageListener(fn: (session: SessionSummary, raw: unknown) => void): void {
    this.#usage = fn;
  }

  /* ---------------- approvals ---------------- */

  permissions(sessionId?: string): PermissionRequest[] {
    return [...this.#perms.values()]
      .filter((p) => (sessionId ? p.sessionId === sessionId : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async respondPermission(
    requestId: string,
    optionId: string,
    by: PromptSource | 'agent',
    note = false,
  ): Promise<void> {
    const p = this.#perms.get(requestId);
    if (!p) return fail('not_found', 'this request was already answered');
    if (!p.options.some((o) => o.id === optionId)) fail('bad_request', 'unknown option');
    // Answer goes to the backend that owns the session (sub-agents: their root's backend).
    let owner = this.#entry(p.sessionId);
    while (owner.childExternalId && owner.summary.parentId) owner = this.#entry(owner.summary.parentId);
    if (!owner.live) {
      this.#perms.delete(requestId);
      return fail('conflict', 'the agent is no longer running');
    }
    await owner.live.respond(requestId, optionId);
    this.#perms.delete(requestId);
    this.#deps.bus.emit('permission.resolved', {
      requestId,
      sessionId: p.sessionId,
      outcome: 'selected',
      optionId,
      by,
    });
    const opt = p.options.find((o) => o.id === optionId);
    const asker = this.#entry(p.sessionId);
    if (opt?.kind.startsWith('reject')) {
      // The denial is part of the conversation: say what was denied and whether a note is expected.
      const who = PROVIDERS[asker.summary.provider].label;
      this.#system(
        asker,
        'info',
        by === 'agent'
          ? `The orchestrating session denied ${p.title}`
          : note
            ? `You denied ${p.title} · tell ${who} why (optional)`
            : `You denied ${p.title}`,
        note ? 'denied-note' : 'denied',
      );
    }
    if (by === 'agent' && opt && !opt.kind.startsWith('reject'))
      this.#system(asker, 'info', `The orchestrating session allowed ${p.title}`, 'allowed-by-agent');
    if (opt && this.permissions(p.sessionId).length === 0 && asker.summary.state === 'waiting') {
      this.#update(asker, {
        state: 'running',
        statusLine: opt.kind.startsWith('reject') ? 'denied · continuing' : 'working',
      });
    }
  }

  /* ---------------- revert (ag-revert) ---------------- */

  async revertEdit(sessionId: string, toolCallId: string): Promise<GitOpResult> {
    const e = this.#entry(sessionId);
    const idx = e.items.findIndex((it) => it.kind === 'tool' && it.toolCall.id === toolCallId);
    const item = e.items[idx];
    if (item?.kind !== 'tool') return fail('not_found', 'no such tool call');
    const changes = (item.toolCall.changes ?? []).filter((c) => c.revertible && c.patch);
    if (!changes.length) return fail('conflict', 'this edit can no longer be reverted');
    const root = e.summary.worktreePath;
    // Plan everything first so a conflict changes nothing.
    const plan: Array<{ abs: string; rel: string; result: { text: string } | { deleteFile: true } }> = [];
    for (const c of changes) {
      const abs = await resolveInside(root, c.path);
      if (!isWithin(root, abs)) return fail('forbidden', 'edit is outside the checkout');
      let current = '';
      try {
        current = await readFile(abs, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        return fail('conflict', `${c.path} no longer exists`);
      }
      const result = reverseApply(current, c.patch as string);
      if (!result)
        return fail('conflict', `Later edits touched the same lines in ${c.path}. Revert it in Code review.`);
      plan.push({ abs, rel: c.path, result });
    }
    for (const p of plan) {
      if ('deleteFile' in p.result) await rm(p.abs, { force: true });
      else await writeFile(p.abs, p.result.text);
    }
    const call: ToolCall = {
      ...item.toolCall,
      changes: item.toolCall.changes?.map((c) =>
        plan.some((p) => p.rel === c.path) ? { ...c, revertible: false, reverted: true } : c,
      ),
    };
    this.#item(e, 'replace', { ...item, toolCall: call });
    this.#deps.bus.emit('toolcall.updated', call);
    const files = plan.map((p) => p.rel).join(', ');
    this.#system(e, 'info', `You reverted the edit to ${files}.`, 'reverted');
    e.notes = [
      ...(e.notes ?? []),
      `Note from the user: your edit to ${files} (tool call ${toolCallId}) was reverted.`,
    ];
    this.#save(e);
    return { ok: true, command: `revert agent edit · ${files}`, stdout: '', stderr: '', exitCode: 0 };
  }

  /* ---------------- shutdown (D14) ---------------- */

  async stopAll(): Promise<void> {
    const live = [...this.#entries.values()].filter((e) => e.live);
    await Promise.all(
      live.map(async (e) => {
        e.closing = true;
        if (e.rate) clearTimeout(e.rate.timer);
        await e.live?.close().catch(() => {});
        e.live = undefined;
        this.#settleTools(e);
        e.summary = { ...e.summary, state: 'stopped', statusLine: 'app closed', updatedAt: now() };
      }),
    );
    for (const e of this.#entries.values()) if (e.closing) this.#save(e);
    await this.#flush();
  }
}
