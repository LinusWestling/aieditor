/**
 * The daemon API: every request a client (desktop UI or paired phone) can make.
 *
 * - `params` is a zod schema. The daemon validates every incoming request against it,
 *   because requests can come from the internet-facing remote route (D2, D17).
 * - `access` says who may call it. `desktop` methods are refused for paired devices
 *   (no editor, no shell, no settings that widen access on the phone: D6, D15).
 * - The result type is carried as a phantom type; see `MethodResult`.
 *
 * Adding a method: add it here, then register a handler in the owning daemon module.
 * Methods without a handler answer `not_implemented`.
 */
import { z } from 'zod';
import type {
  AgentBackendInfo,
  ChatItem,
  ExternalSession,
  ModelOption,
  SessionSummary,
} from './domain/agents.ts';
import { EFFORT_ID_RE } from './domain/agents.ts';
import type { PermissionRequest, SpawnRequest } from './domain/approvals.ts';
import type {
  ConflictFile,
  FileContent,
  FileEntry,
  GitBranch,
  GitCommit,
  GitDiffFile,
  GitMergePreview,
  GitOpResult,
  GitStash,
  GitStatus,
  RecentRepo,
  RepoChild,
  RepoInfo,
  WorktreeInfo,
} from './domain/git.ts';
import type { AgentToolsInfo, MemoryList } from './domain/knowledge.ts';
import type {
  AppInfo,
  DevServerConfig,
  DevServerState,
  DiscoveredRepo,
  InstructionFileInfo,
  NativeAttention,
  PairedDevice,
  PairingCode,
  PreviewItem,
  RemoteProviderInfo,
  RemoteStatus,
  Settings,
  SkillInfo,
  TerminalInfo,
} from './domain/system.ts';
import type { ProviderUsage } from './domain/usage.ts';

export type Access = 'device' | 'desktop';

export interface MethodDef<P extends z.ZodType, R> {
  params: P;
  access: Access;
  /** Phantom: never set at runtime. */
  readonly __result?: R;
}

const def =
  <R>() =>
  <P extends z.ZodType>(params: P, access: Access): MethodDef<P, R> => ({ params, access });

/* ---------- reusable schemas ---------- */
const repoId = z.string().min(1).max(64);
const sessionId = z.string().min(1).max(128);
/** Repo-relative path. The daemon additionally resolves and confines it to the checkout. */
const relPath = z.string().min(1).max(4096);
const gitRef = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^\s~^:?*[\\]+$/, 'invalid ref')
  .refine((s) => !s.startsWith('-'), 'ref may not start with -');
const approvalMode = z.enum(['ask', 'accept-edits', 'plan', 'yolo']);
const effortId = z.string().regex(EFFORT_ID_RE, 'not an effort level');
const providerId = z.enum(['claude', 'codex', 'gemini', 'kimi']);
const backendId = z.enum([
  'claude-native',
  'claude-acp',
  'codex-acp',
  'antigravity-acp',
  'gemini-cli-acp',
  'kimi-acp',
]);
const empty = z.object({}).strict();
const repoOnly = z.object({ repoId }).strict();
/** A memory file in an agent's store: a plain `.md` name, never the index (MEMORY.md) or a path. */
const memoryId = z
  .string()
  .regex(/^[\w][\w.-]{0,99}\.md$/, 'not a memory file')
  .refine((s) => s !== 'MEMORY.md', 'not a memory file');
const hunkSel = z.object({ path: relPath, hunkIds: z.array(z.string()).min(1) }).strict();

export const METHODS = {
  /* ---------------- app ---------------- */
  'app.info': def<AppInfo>()(empty, 'device'),
  'events.subscribe': def<{ topics: string[] }>()(
    z.object({ topics: z.array(z.string()).max(64) }).strict(),
    'device',
  ),

  /* ---------------- repos ---------------- */
  'repo.recent': def<RecentRepo[]>()(empty, 'device'),
  /** `folder: true` also accepts a plain folder (a workspace of several repositories); otherwise it must be a repository. */
  'repo.open': def<RepoInfo>()(
    z.object({ path: z.string().min(1).max(4096), folder: z.boolean().optional() }).strict(),
    'desktop',
  ),
  /** Git repositories inside a folder workspace (depth <= 3), changed ones first. `refresh` rescans the disk. */
  'repo.children': def<RepoChild[]>()(
    z.object({ repoId, refresh: z.boolean().optional() }).strict(),
    'device',
  ),
  'repo.get': def<RepoInfo>()(repoOnly, 'device'),
  'repo.forget': def<null>()(repoOnly, 'desktop'),

  /* ---------------- git (D10) ---------------- */
  'git.status': def<GitStatus>()(repoOnly, 'device'),
  'git.diff': def<GitDiffFile[]>()(
    z
      .object({
        repoId,
        path: relPath.optional(),
        staged: z.boolean().optional(),
        /** Diff vs a base ref (cr-vsbase). */
        base: gitRef.optional(),
        contextLines: z.number().int().min(0).max(100).optional(),
        /** Diff of one commit (or `stash@{n}`) against its first parent (cr-log, cr-stash). */
        commit: gitRef.optional(),
      })
      .strict(),
    'device',
  ),
  'git.stage': def<GitOpResult>()(
    z.object({ repoId, paths: z.array(relPath).optional(), hunks: z.array(hunkSel).optional() }).strict(),
    'desktop',
  ),
  'git.unstage': def<GitOpResult>()(
    z.object({ repoId, paths: z.array(relPath).optional(), hunks: z.array(hunkSel).optional() }).strict(),
    'desktop',
  ),
  'git.discard': def<GitOpResult>()(
    z.object({ repoId, paths: z.array(relPath).optional(), hunks: z.array(hunkSel).optional() }).strict(),
    'desktop',
  ),
  'git.commit': def<GitOpResult>()(
    z
      .object({
        repoId,
        message: z.string().min(1).max(20_000),
        /** Phone commit (NOTES §5 q5): commit all tracked changes instead of the staged set. */
        all: z.boolean().optional(),
        amend: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),
  'git.fetch': def<GitOpResult>()(z.object({ repoId, remote: gitRef.optional() }).strict(), 'device'),
  'git.pull': def<GitOpResult>()(z.object({ repoId, ffOnly: z.boolean().optional() }).strict(), 'desktop'),
  'git.push': def<GitOpResult>()(
    z.object({ repoId, setUpstream: z.boolean().optional(), remote: gitRef.optional() }).strict(),
    'device',
  ),
  'git.branches': def<GitBranch[]>()(repoOnly, 'device'),
  'git.checkout': def<GitOpResult>()(z.object({ repoId, ref: gitRef }).strict(), 'desktop'),
  'git.branch.create': def<GitOpResult>()(
    z.object({ repoId, name: gitRef, from: gitRef.optional(), checkout: z.boolean().optional() }).strict(),
    'desktop',
  ),
  /** Delete a local branch. Without `force` git refuses a branch that is not merged (`git branch -d`). */
  'git.branch.delete': def<GitOpResult>()(
    z.object({ repoId, name: gitRef, force: z.boolean().optional() }).strict(),
    'desktop',
  ),
  'git.log': def<GitCommit[]>()(
    z
      .object({
        repoId,
        ref: gitRef.optional(),
        path: relPath.optional(),
        limit: z.number().int().min(1).max(500).optional(),
        skip: z.number().int().min(0).optional(),
        /** All branches instead of the current one (cr-log "All branches"). */
        all: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),
  'git.show': def<FileContent>()(z.object({ repoId, ref: gitRef, path: relPath }).strict(), 'device'),
  'git.stash.list': def<GitStash[]>()(repoOnly, 'device'),
  'git.stash.push': def<GitOpResult>()(
    z
      .object({ repoId, message: z.string().max(500).optional(), includeUntracked: z.boolean().optional() })
      .strict(),
    'desktop',
  ),
  'git.stash.pop': def<GitOpResult>()(
    z.object({ repoId, index: z.number().int().min(0) }).strict(),
    'desktop',
  ),
  'git.stash.apply': def<GitOpResult>()(
    z.object({ repoId, index: z.number().int().min(0) }).strict(),
    'desktop',
  ),
  'git.stash.drop': def<GitOpResult>()(
    z.object({ repoId, index: z.number().int().min(0) }).strict(),
    'desktop',
  ),
  'git.merge': def<GitOpResult>()(z.object({ repoId, ref: gitRef }).strict(), 'desktop'),
  'git.merge.preview': def<GitMergePreview>()(z.object({ repoId, ref: gitRef }).strict(), 'desktop'),
  'git.merge.abort': def<GitOpResult>()(repoOnly, 'desktop'),
  'git.conflicts': def<ConflictFile[]>()(repoOnly, 'desktop'),
  'git.resolve': def<GitOpResult>()(
    z
      .object({
        repoId,
        path: relPath,
        content: z.string().max(10_000_000),
        /** Resolve a modify/delete conflict by deleting the file (`content` is ignored). */
        remove: z.boolean().optional(),
      })
      .strict(),
    'desktop',
  ),

  /* ---------------- worktrees (D5) ---------------- */
  'worktree.list': def<WorktreeInfo[]>()(repoOnly, 'device'),
  'worktree.create': def<WorktreeInfo>()(
    z.object({ repoId, branch: gitRef, from: gitRef.optional() }).strict(),
    'desktop',
  ),
  'worktree.remove': def<GitOpResult>()(
    z
      .object({
        repoId,
        path: z.string().min(1).max(4096),
        force: z.boolean().optional(),
        /** Also delete the worktree's branch (Discard worktree…). */
        deleteBranch: z.boolean().optional(),
      })
      .strict(),
    'desktop',
  ),

  /* ---------------- files (light editor: desktop only, D6) ---------------- */
  'fs.list': def<FileEntry[]>()(z.object({ repoId, dir: z.string().max(4096) }).strict(), 'device'),
  'fs.read': def<FileContent>()(z.object({ repoId, path: relPath }).strict(), 'device'),
  'fs.write': def<FileContent>()(
    z
      .object({
        repoId,
        path: relPath,
        content: z.string().max(10_000_000),
        expectedMtimeMs: z.number().optional(),
      })
      .strict(),
    'desktop',
  ),

  /* ---------------- agents + sessions (D4, D5, D22, D34) ---------------- */
  /** `refresh` re-probes the CLIs instead of answering from the short cache. */
  'agents.list': def<AgentBackendInfo[]>()(z.object({ refresh: z.boolean().optional() }).strict(), 'device'),
  /**
   * Models a backend offers (composer agent picker, ag-new). Cached per backend; the first call may start
   * the CLI once in a scratch folder (ACP session/new). Empty when it can't tell (e.g. signed out).
   */
  'agents.models': def<ModelOption[]>()(
    z.object({ backend: backendId, refresh: z.boolean().optional() }).strict(),
    'device',
  ),
  'session.list': def<SessionSummary[]>()(z.object({ repoId: repoId.optional() }).strict(), 'device'),
  'session.get': def<{ summary: SessionSummary; items: ChatItem[] }>()(
    z.object({ sessionId }).strict(),
    'device',
  ),
  /** Short-lived signed URL for an image attached to a message (item.images[].id). */
  'session.imageUrl': def<{ url: string }>()(
    z.object({ sessionId, imageId: z.string().regex(/^[\w-]+\.(png|jpe?g|gif|webp)$/) }).strict(),
    'device',
  ),
  'session.create': def<SessionSummary>()(
    z
      .object({
        repoId,
        provider: providerId,
        backend: backendId.optional(),
        mode: approvalMode.optional(),
        /** `main` checkout, a `new` worktree, or an existing worktree path. */
        worktree: z.union([z.literal('main'), z.literal('new'), z.object({ path: z.string() }).strict()]),
        title: z.string().max(200).optional(),
        model: z.string().max(100).optional(),
        effort: effortId.optional(),
        prompt: z.string().max(200_000).optional(),
      })
      .strict(),
    'device',
  ),
  'session.prompt': def<null>()(
    z
      .object({
        sessionId,
        text: z.string().min(1).max(200_000),
        /** Attached images (base64, no data: prefix), sent to the agent as ACP image blocks. */
        images: z
          .array(
            z
              .object({
                mimeType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
                data: z.string().min(1).max(14_000_000),
              })
              .strict(),
          )
          .max(5)
          .optional(),
      })
      .strict(),
    'device',
  ),
  'session.cancel': def<null>()(z.object({ sessionId }).strict(), 'device'),
  /**
   * Restart a stopped, crashed or signed-out session (resumes the CLI session where supported) and
   * resend the prompt that failed or was queued (ag-crash, ag-login, ag-rate "Retry now").
   */
  'session.retry': def<SessionSummary>()(z.object({ sessionId }).strict(), 'device'),
  'session.close': def<null>()(z.object({ sessionId }).strict(), 'device'),
  /**
   * Archive (stop the CLI, keep the chat, list it under Archived) or unarchive a session.
   * Archiving takes its children along; prompting an archived session unarchives it.
   */
  'session.archive': def<SessionSummary>()(z.object({ sessionId, archived: z.boolean() }).strict(), 'device'),
  'session.setMode': def<SessionSummary>()(
    /** Switching to yolo needs `confirmYolo: true` (ag-yolo-confirm): enforced in the daemon. */
    z
      .object({
        sessionId,
        mode: approvalMode,
        confirmYolo: z.boolean().optional(),
        force: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),
  /** Switch a running session's model, where the backend supports it (`AgentBackendInfo.modelSwitch`). */
  /** A message that was never delivered (the user stopped the turn first): send it now or drop it. */
  'session.unsent': def<null>()(
    z.object({ sessionId, itemId: z.string(), action: z.enum(['send', 'discard']) }).strict(),
    'device',
  ),
  /** Switch a session's reasoning effort (`AgentBackendInfo.effortSwitch`); a stopped session uses it on restart. */
  'session.setEffort': def<SessionSummary>()(
    z.object({ sessionId, effort: effortId, force: z.boolean().optional() }).strict(),
    'device',
  ),
  'session.setModel': def<SessionSummary>()(
    z.object({ sessionId, model: z.string().min(1).max(100), force: z.boolean().optional() }).strict(),
    'device',
  ),
  'session.revertEdit': def<GitOpResult>()(
    z.object({ sessionId, toolCallId: z.string() }).strict(),
    'desktop',
  ),
  'session.external.list': def<ExternalSession[]>()(
    z.object({ repoId, backend: backendId }).strict(),
    'desktop',
  ),
  'session.resume': def<SessionSummary>()(
    z.object({ repoId, backend: backendId, externalId: z.string().min(1).max(200) }).strict(),
    'desktop',
  ),

  /* ---------------- approvals (D7, D9) ---------------- */
  'permission.list': def<PermissionRequest[]>()(
    z.object({ sessionId: sessionId.optional() }).strict(),
    'device',
  ),
  'permission.respond': def<null>()(
    z
      .object({
        requestId: z.string(),
        optionId: z.string(),
        /** A deny the user will explain in their next message ("Deny with note…"). */
        note: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),

  /* ---------------- hub (D23–D25, D33, D35) ---------------- */
  'hub.spawn.list': def<SpawnRequest[]>()(empty, 'device'),
  'hub.spawn.respond': def<null>()(
    z
      .object({
        requestId: z.string().max(128),
        approve: z.boolean(),
        task: z.string().max(200_000).optional(),
        /** The card lets the user change agent, model and workspace before approving (ag-spawn). */
        provider: providerId.optional(),
        backend: backendId.optional(),
        model: z.string().max(100).optional(),
        /** Empty string: clear it (the CLI's default). */
        effort: z.union([effortId, z.literal('')]).optional(),
        worktree: z.enum(['new', 'parent']).optional(),
        /** Deny with note: passed to the parent agent. */
        note: z.string().max(2000).optional(),
        /** Queue until a child slot frees up instead of starting now (ag-auto limit card). */
        queue: z.boolean().optional(),
      })
      .strict(),
    'device',
  ),
  /**
   * The D39 opt-in "Let agents approve Kimi" on its own, so a paired phone can switch it (settings.set
   * stays desktop-only). Saved like any setting: it stays as set until switched again.
   */
  'hub.kimiAgentApproval.set': def<Settings>()(z.object({ enabled: z.boolean() }).strict(), 'device'),
  'hub.autoDelegate.set': def<SessionSummary>()(
    z.object({ sessionId, enabled: z.boolean() }).strict(),
    'device',
  ),
  /** One-click handoff to another provider when a limit is hit (D35). Never automatic. */
  'hub.handoff': def<SessionSummary>()(
    z
      .object({
        sessionId,
        provider: providerId,
        backend: backendId.optional(),
        model: z.string().max(100).optional(),
        /** User-edited summary sent as the new session's first prompt (ag-handoff). */
        summary: z.string().max(20_000).optional(),
        /** Let the new session read the old chat via hub read_session (default true). */
        readChat: z.boolean().optional(),
        /** `same` (default): same checkout as the paused session. `new`: own worktree. */
        worktree: z.enum(['same', 'new']).optional(),
      })
      .strict(),
    'device',
  ),

  /* ---------------- usage (D30) ---------------- */
  'usage.snapshot': def<ProviderUsage[]>()(empty, 'device'),
  'usage.refresh': def<ProviderUsage[]>()(z.object({ provider: providerId.optional() }).strict(), 'device'),

  /* ---------------- preview + dev server (D11, D16) ---------------- */
  'preview.list': def<PreviewItem[]>()(repoOnly, 'device'),
  /** Short-lived, path-scoped URL for the file viewer. */
  'preview.url': def<{ url: string; expiresAt: string }>()(
    z.object({ repoId, path: relPath }).strict(),
    'device',
  ),
  /**
   * Where does a file named by a `preview:` link live? Absolute paths are looked up as given; relative ones are
   * tried in this repo, in repositories nested inside it, then in the other recent repos. `repoId` is set when the
   * folder is a known repository (otherwise the desktop app opens it from `abs`).
   */
  'preview.locate': def<{ abs: string; repoId: string | null } | null>()(
    z.object({ repoId, path: relPath }).strict(),
    'device',
  ),
  'devserver.configs': def<DevServerConfig[]>()(repoOnly, 'device'),
  'devserver.saveConfigs': def<DevServerConfig[]>()(
    z
      .object({
        repoId,
        configs: z.array(
          z
            .object({
              id: z.string().min(1).max(64),
              name: z.string().min(1).max(100),
              command: z.string().min(1).max(2000),
              cwd: z.string().max(4096).optional(),
              port: z.number().int().min(1).max(65535),
              env: z.record(z.string(), z.string()).optional(),
              phone: z.boolean().optional(),
            })
            .strict(),
        ),
      })
      .strict(),
    'desktop',
  ),
  'devserver.state': def<DevServerState[]>()(repoOnly, 'device'),
  'devserver.start': def<DevServerState>()(z.object({ repoId, configId: z.string() }).strict(), 'device'),
  'devserver.stop': def<DevServerState>()(z.object({ repoId, configId: z.string() }).strict(), 'device'),
  'devserver.logs': def<string>()(
    z.object({ repoId, configId: z.string(), tail: z.number().int().max(10_000).optional() }).strict(),
    'device',
  ),

  /* ---------------- terminal drawer (D15: desktop only) ---------------- */
  'terminal.list': def<TerminalInfo[]>()(z.object({ repoId: repoId.optional() }).strict(), 'desktop'),
  'terminal.open': def<TerminalInfo>()(
    z
      .object({
        repoId,
        cwd: z.string().optional(),
        cols: z.number().int().min(10).max(1000),
        rows: z.number().int().min(2).max(500),
      })
      .strict(),
    'desktop',
  ),
  'terminal.write': def<null>()(
    z.object({ terminalId: z.string(), data: z.string().max(1_000_000) }).strict(),
    'desktop',
  ),
  'terminal.resize': def<null>()(
    z
      .object({ terminalId: z.string(), cols: z.number().int().min(10), rows: z.number().int().min(2) })
      .strict(),
    'desktop',
  ),
  'terminal.close': def<null>()(z.object({ terminalId: z.string() }).strict(), 'desktop'),
  /** Recent output (bounded scrollback) so a re-mounted view can repaint before live `terminal.data`. */
  /** Claude native mode (W3): the current `native.attention` of a session, for a fresh view. */
  'native.attention': def<NativeAttention | null>()(z.object({ sessionId }).strict(), 'device'),
  'terminal.snapshot': def<{ info: TerminalInfo; data: string }>()(
    z.object({ terminalId: z.string() }).strict(),
    'desktop',
  ),

  /* ---------------- remote + devices + push (D2, D7, D17, D27) ---------------- */
  'remote.status': def<RemoteStatus>()(empty, 'device'),
  'remote.enable': def<RemoteStatus>()(
    z
      .object({
        provider: z.enum(['tailscale', 'cloudflare']),
        hostname: z.string().max(253).optional(),
        /** Cloudflare: the email the Access policy allows (shown in setup; the policy lives in Cloudflare). */
        accessEmail: z.email().max(254).optional(),
      })
      .strict(),
    'desktop',
  ),
  'remote.disable': def<RemoteStatus>()(empty, 'desktop'),
  'remote.providers': def<RemoteProviderInfo[]>()(empty, 'desktop'),
  'pairing.start': def<PairingCode>()(empty, 'desktop'),
  /** Desktop compares the words with the phone's screen (ob-pair step 3). */
  'pairing.confirm': def<null>()(
    z.object({ pairingId: z.string().min(1).max(64), accept: z.boolean() }).strict(),
    'desktop',
  ),
  'pairing.cancel': def<null>()(empty, 'desktop'),
  'devices.list': def<PairedDevice[]>()(empty, 'desktop'),
  'devices.revoke': def<null>()(z.object({ deviceId: z.string() }).strict(), 'desktop'),
  'push.vapidKey': def<{ publicKey: string }>()(empty, 'device'),
  'push.subscribe': def<null>()(
    z
      .object({
        endpoint: z.url().max(2048),
        expirationTime: z.number().nullable().optional(),
        keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }).strict(),
      })
      .strict(),
    'device',
  ),
  'push.unsubscribe': def<null>()(empty, 'device'),
  /** Whether this device has a push subscription on file (ph-profile, ph-confirm). */
  'push.status': def<{ subscribed: boolean }>()(empty, 'device'),
  /** Desktop: send a test notification to every subscribed device (st-remote). */
  'push.test': def<{ sent: number; failed: number }>()(empty, 'desktop'),
  /** Phone: remove its own pairing (ph-profile "Unpair this phone"). */
  'devices.unpairSelf': def<null>()(empty, 'device'),

  /* ---------------- settings + skills ---------------- */
  'settings.get': def<Settings>()(empty, 'device'),
  'settings.set': def<Settings>()(z.object({ patch: z.record(z.string(), z.unknown()) }).strict(), 'desktop'),
  'skills.list': def<SkillInfo[]>()(z.object({ repoId: repoId.optional() }).strict(), 'device'),
  /** Link one skill folder into the checkout's `.claude/skills` (a symlink; junction on Windows). Never overwrites a real folder. */
  'skills.link': def<SkillInfo[]>()(
    z
      .object({ repoId: repoId.optional(), name: z.string().min(1).max(64), scope: z.enum(['user', 'repo']) })
      .strict(),
    'desktop',
  ),
  'skills.unlink': def<SkillInfo[]>()(
    z
      .object({ repoId: repoId.optional(), name: z.string().min(1).max(64), scope: z.enum(['user', 'repo']) })
      .strict(),
    'desktop',
  ),
  'skills.instructions': def<InstructionFileInfo[]>()(repoOnly, 'device'),
  /** Apply the proposed import line to CLAUDE.md or GEMINI.md of the repo, after the UI showed the diff. */
  'skills.instructions.fix': def<InstructionFileInfo[]>()(
    z.object({ repoId, file: z.enum(['CLAUDE.md', 'GEMINI.md']) }).strict(),
    'desktop',
  ),
  /** What a harness can use: its built-in tools and the MCP servers its own config files declare (read-only). */
  'agents.tools': def<AgentToolsInfo>()(
    z.object({ backend: backendId, repoId: repoId.optional() }).strict(),
    'desktop',
  ),
  /** The memories agents saved for this repository (Claude Code's per-project memory store). */
  'memory.list': def<MemoryList>()(repoOnly, 'desktop'),
  /** Create (no id) or rewrite one memory; the store's MEMORY.md index is kept in step. */
  'memory.save': def<MemoryList>()(
    z
      .object({
        repoId,
        id: memoryId.optional(),
        type: z.enum(['user', 'feedback', 'project', 'reference', 'other']),
        name: z.string().trim().min(1).max(120),
        description: z.string().max(500),
        body: z.string().max(20_000),
      })
      .strict(),
    'desktop',
  ),
  'memory.delete': def<MemoryList>()(z.object({ repoId, id: memoryId }).strict(), 'desktop'),
  /** Copy a memory into the repo's AGENTS.md (under "Shared memory"), which every agent reads. */
  'memory.share': def<{ file: string }>()(z.object({ repoId, id: memoryId }).strict(), 'desktop'),
  /* ---------------- first run (ob-repo) ---------------- */
  'repo.discover': def<DiscoveredRepo[]>()(empty, 'desktop'),
  /** `git init` for a folder that is not a repository yet, after the user confirmed. */
  'repo.init': def<RepoInfo>()(z.object({ path: z.string().min(1).max(4096) }).strict(), 'desktop'),
} as const;

export type MethodName = keyof typeof METHODS;
export type MethodParams<M extends MethodName> = z.input<(typeof METHODS)[M]['params']>;
export type ParsedParams<M extends MethodName> = z.output<(typeof METHODS)[M]['params']>;
export type MethodResult<M extends MethodName> =
  (typeof METHODS)[M] extends MethodDef<z.ZodType, infer R> ? R : never;

export const isMethodName = (s: string): s is MethodName => Object.hasOwn(METHODS, s);
