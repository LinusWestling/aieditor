/** Agent providers, backends, approval modes and the session model (D4, D5, D22, D32–D34). */

export type ProviderId = 'claude' | 'codex' | 'gemini' | 'kimi';

/**
 * A provider can have several backends. Claude: native PTY for subscription users,
 * ACP for API keys (D22). Gemini: Antigravity for Google accounts, Gemini CLI for
 * API key / enterprise (D32). Shown to the user as one provider.
 */
export type BackendId =
  | 'claude-native'
  | 'claude-acp'
  | 'codex-acp'
  | 'antigravity-acp'
  | 'gemini-cli-acp'
  | 'kimi-acp';

export const PROVIDERS: Record<ProviderId, { label: string; monogram: string; backends: BackendId[] }> = {
  claude: { label: 'Claude Code', monogram: 'CC', backends: ['claude-native', 'claude-acp'] },
  codex: { label: 'Codex', monogram: 'Cx', backends: ['codex-acp'] },
  gemini: { label: 'Gemini', monogram: 'Gm', backends: ['antigravity-acp', 'gemini-cli-acp'] },
  kimi: { label: 'Kimi Code', monogram: 'Km', backends: ['kimi-acp'] },
};

export const BACKEND_PROVIDER: Record<BackendId, ProviderId> = {
  'claude-native': 'claude',
  'claude-acp': 'claude',
  'codex-acp': 'codex',
  'antigravity-acp': 'gemini',
  'gemini-cli-acp': 'gemini',
  'kimi-acp': 'kimi',
};

/** App-level approval modes (D34). Default: accept-edits. */
export type ApprovalMode = 'ask' | 'accept-edits' | 'plan' | 'yolo';
export const DEFAULT_APPROVAL_MODE: ApprovalMode = 'accept-edits';

/** One row of the st-approvals mapping table: the CLI's own name for a mode, or why it's unavailable. */
export interface ModeMapping {
  mode: ApprovalMode;
  /** CLI's own mode id / flag value, or null if the CLI has no such mode. */
  native: string | null;
  /** Shown when greyed out, or as the honest gap vs. the app's wording (research D9 table). */
  note?: string;
  unverified?: boolean;
}

export type LoginStatus = 'signed-in' | 'signed-out' | 'expired' | 'unknown';
export type LoginMethod = 'native' | 'subscription' | 'api-key' | 'enterprise';

export interface AgentBackendInfo {
  backend: BackendId;
  provider: ProviderId;
  installed: boolean;
  version?: string;
  command?: string;
  login: { status: LoginStatus; method: LoginMethod | null; plan?: string };
  modes: ModeMapping[];
  capabilities: {
    nestedSubagents: boolean;
    resume: boolean;
    list: boolean;
    fork: boolean;
    hub: boolean;
  };
  /** The CLI's own login command, run in the terminal drawer (ag-login-term). Absent: no CLI login (API key). */
  loginCommand?: string[];
  /** Dev/QA mock agent (ARCHITECTURE §7.3): the UI shows a MOCK chip. */
  mock?: boolean;
  /** Installed but the probe failed (shown in st-agents / ag-new). */
  error?: string;
  /**
   * Models this backend offers, besides the CLI's own default (no `model`). Absent: not known yet;
   * `agents.models` probes and caches them (ACP: session/new; Claude native: the --model aliases).
   */
  models?: ModelOption[];
  /** A running session can switch model (`session.setModel`); otherwise the model is shown read-only. */
  modelSwitch?: boolean;
}

export interface ModelOption {
  /** What the CLI takes: an ACP model id / config value, or a `claude --model` alias. */
  id: string;
  label: string;
  description?: string;
}

/** `claude --model` aliases accepted by Claude Code 2.1.318 (checked against the installed CLI). */
export const CLAUDE_MODEL_ALIASES: ModelOption[] = [
  { id: 'fable', label: 'Fable', description: 'Latest Fable model' },
  { id: 'opus', label: 'Opus', description: 'Latest Opus model' },
  { id: 'sonnet', label: 'Sonnet', description: 'Latest Sonnet model' },
  { id: 'haiku', label: 'Haiku', description: 'Latest Haiku model' },
  { id: 'opusplan', label: 'Opus plan', description: 'Opus in plan mode, Sonnet otherwise' },
];

/** Short label for a model id ("claude-opus-5-5" → as offered, else the id). */
export function modelLabel(id: string | undefined, models: ModelOption[] | undefined): string {
  if (!id) return 'CLI default';
  return models?.find((m) => m.id === id)?.label ?? prettyModel(id);
}

/**
 * A model id the backend did not list (an older turn, another backend): "claude-opus-5-5" and
 * "claude-opus-5-5-20261101" read "Opus 5.5", an alias "haiku" reads "Haiku"; anything else stays as is.
 */
function prettyModel(id: string): string {
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const c = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (c?.[1] && c[2]) return `${cap(c[1])} ${c[2]}${c[3] ? `.${c[3]}` : ''}`;
  return /^[a-z]+$/.test(id) ? cap(id) : id;
}

export type SessionState = 'starting' | 'running' | 'waiting' | 'idle' | 'done' | 'error' | 'stopped';

export type SessionOrigin = 'user' | 'hub' | 'subagent';

export interface SessionSummary {
  id: string;
  repoId: string;
  /** Checkout the agent runs in: the main checkout or its own worktree (D5). */
  worktreePath: string;
  provider: ProviderId;
  backend: BackendId;
  title: string;
  state: SessionState;
  mode: ApprovalMode;
  model?: string;
  /** Hub parent (D23) or owning agent for its own sub-agents (D5a). */
  parentId?: string;
  origin: SessionOrigin;
  depth: number;
  /** The CLI's own session id, for resume. */
  externalId?: string;
  /** One-line live status: "running typecheck", "needs you", … */
  statusLine?: string;
  autoDelegate: boolean;
  /** Put away: its CLI is stopped, the chat is kept and the tree lists it under Archived. */
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalSession {
  externalId: string;
  backend: BackendId;
  title: string;
  updatedAt: string;
  cwd?: string;
}

export type ToolKind =
  | 'read'
  | 'edit'
  | 'delete'
  | 'move'
  | 'search'
  | 'execute'
  | 'think'
  | 'fetch'
  | 'hub'
  | 'agent'
  | 'other';

export type ToolStatus = 'pending' | 'awaiting-permission' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface FileChange {
  path: string;
  additions: number;
  deletions: number;
  /** Unified diff text of this edit, for the inline diff card. */
  patch?: string;
  /** True while the edit can still be reverted from the card (ag-revert). */
  revertible: boolean;
  /** Set once the user reverted this edit from its card. */
  reverted?: boolean;
}

export interface ToolCall {
  id: string;
  sessionId: string;
  kind: ToolKind;
  title: string;
  status: ToolStatus;
  locations?: { path: string; line?: number }[];
  changes?: FileChange[];
  /** Tail of live output (read-only, ag-output). */
  output?: string;
  /** For `agent` tool calls: the child session it created (D5a). */
  childSessionId?: string;
  startedAt: string;
  endedAt?: string;
}

export interface PlanEntry {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

/** One row in the chat transcript of a session. */
export type ChatItem =
  | {
      kind: 'user';
      id: string;
      at: string;
      text: string;
      source: 'desktop' | 'device';
      /**
       * Sent while the agent was busy: `queued` until the agent picks it up (then `sent` with `sentAt`);
       * `not-sent` when the user stopped the turn first (Send / Discard); `discarded` is hidden.
       */
      delivery?: 'queued' | 'sent' | 'not-sent' | 'discarded';
      /** When a queued message was handed to the agent; the chat shows it at that point. */
      sentAt?: string;
    }
  | {
      kind: 'agent';
      id: string;
      at: string;
      text: string;
      streaming?: boolean;
      /** Model id that wrote this reply, when the backend knows it (the turn header shows it). */
      model?: string;
    }
  | { kind: 'thought'; id: string; at: string; text: string }
  | { kind: 'tool'; id: string; at: string; toolCall: ToolCall }
  | { kind: 'plan'; id: string; at: string; entries: PlanEntry[] }
  | {
      kind: 'hub';
      id: string;
      at: string;
      /** TASK = parent→child, REPORT = child→parent (wireframes v2.1). */
      direction: 'task' | 'report' | 'message';
      fromSessionId: string;
      toSessionId: string;
      text: string;
      /** Agent-to-agent text is always untrusted (research D23). Render as quoted data. */
      untrusted: true;
    }
  | { kind: 'system'; id: string; at: string; level: 'info' | 'warn' | 'error'; text: string; code?: string };

/** Default approval mode for a new session: the backend's own default, else its provider's, else the app default (D34). */
export function resolveDefaultMode(
  settings: {
    defaultMode: ApprovalMode;
    perProviderMode: Partial<Record<ProviderId, ApprovalMode>>;
    backends: Partial<Record<BackendId, { defaultMode?: ApprovalMode }>>;
  },
  backend: BackendId,
): ApprovalMode {
  return (
    settings.backends[backend]?.defaultMode ??
    settings.perProviderMode[BACKEND_PROVIDER[backend]] ??
    settings.defaultMode
  );
}
