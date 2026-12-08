import type {
  AgentBackendInfo,
  ApprovalMode,
  BackendId,
  ChatItem,
  ExternalSession,
  PermissionRequest,
  SessionState,
  ToolCall,
} from '@aieditor/shared';

/**
 * The contract between the session registry (modules/sessions, W2) and each agent backend:
 * ACP (agents/acp, W2) and Claude native PTY + hooks (agents/claude-native, W3).
 * The registry owns ids, persistence, events and the approval queue; a backend only
 * translates between one CLI and these callbacks. No backend runs an agent loop of its own.
 */
export interface AgentBackend {
  readonly id: BackendId;
  /** Detect the CLI, its version and login state. Must not trigger a login. */
  probe(): Promise<AgentBackendInfo>;
  start(opts: BackendStartOptions, sink: BackendSink): Promise<BackendSession>;
  /** Past sessions of this CLI for the repo, for "Resume a past CLI session". */
  listExternal?(cwd: string): Promise<ExternalSession[]>;
}

export interface BackendStartOptions {
  sessionId: string;
  cwd: string;
  mode: ApprovalMode;
  model?: string;
  /** Resume this CLI-side session instead of starting a new one. */
  resumeExternalId?: string;
  /** Hub MCP server launch spec (stdio shim for ACP, --mcp-config for native). */
  hub: { command: string; args: string[]; env: Record<string, string> };
  /** Environment for the child; CLAUDE* vars are already stripped (native-mode research). */
  env: Record<string, string>;
}

export interface BackendSession {
  readonly externalId?: string;
  prompt(text: string, from: 'desktop' | 'device'): Promise<void>;
  cancel(): Promise<void>;
  setMode(mode: ApprovalMode): Promise<void>;
  /** Answer a permission request this backend raised. */
  respond(requestId: string, optionId: string): Promise<void>;
  /** Deliver an untrusted hub message (native: asyncRewake hook, never the keyboard). */
  deliverHubMessage(text: string, fromSessionId: string): Promise<void>;
  close(): Promise<void>;
}

/** Callbacks a backend uses to report what the CLI is doing. */
export interface BackendSink {
  state(state: SessionState, statusLine?: string): void;
  item(op: 'append' | 'replace', item: ChatItem): void;
  toolCall(call: ToolCall): void;
  permission(request: Omit<PermissionRequest, 'sessionId'>): void;
  permissionGone(requestId: string, outcome: 'answered-elsewhere' | 'cancelled'): void;
  /** A nested sub-agent session the CLI started itself (D5a; Claude + Codex only). */
  subSession(childExternalId: string, title: string): string;
  externalId(id: string): void;
  usage(raw: unknown): void;
  exited(code: number | null, error?: string): void;
}
