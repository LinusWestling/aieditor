import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  APP_NAME,
  type ApprovalMode,
  type ChatItem,
  CLAUDE_EFFORTS,
  CLAUDE_MODEL_ALIASES,
  type NativeAttention,
  type SessionState,
  type ToolCall,
} from '@aieditor/shared';
import { RpcFailure } from '../../../core/errors.ts';
import type { Logger } from '../../../core/log.ts';
import { type Pty, ptyEnv, spawnPty } from '../../terminal/pty.ts';
import type { TerminalService } from '../../terminal/service.ts';
import type {
  BackendSession,
  BackendSink,
  BackendStartOptions,
  LaunchSpec,
  PromptImage,
  RelaunchOpts,
} from '../backend.ts';
import {
  analyzeScreen,
  BLOCK_MESSAGES,
  DIALOG_TOOLS,
  type GateBlock,
  GateError,
  GateState,
  isSideQuestion,
  isTerminalReport,
  parseDialog,
  planInjection,
  promptMatches,
  readSideQuestion,
  sanitizePrompt,
} from './gate.ts';
import type { HookPayload, HookRouter, HookTarget } from './hooks.ts';
import { logRelaunch, type RelaunchEntry } from './relaunchLog.ts';
import { HeadlessScreen } from './screen.ts';
import {
  buildMcpConfig,
  buildSettings,
  HOOK_TOKEN_ENV,
  relayRuntime,
  type SessionFiles,
  statusLineFor,
  writeSessionFiles,
} from './settings.ts';
import {
  parseSubagentLine,
  readSubagentMeta,
  type SubagentEntry,
  subagentDirFor,
  subagentFile,
  subagentTitle,
} from './subagent.ts';
import {
  changesFromResponse,
  OPT_ALLOW,
  OPT_ALWAYS,
  OPT_DENY,
  oneLine,
  permissionKind,
  permissionOptions,
  planFromTodos,
  responseText,
  toolChanges,
  toolKey,
  toolKind,
  toolPath,
  toolTitle,
} from './tools.ts';
import { isSyntheticPrompt, TranscriptTail } from './transcript.ts';

/** `--permission-mode` per app mode (ARCHITECTURE §5). */
export const NATIVE_MODE_FLAG: Record<ApprovalMode, string> = {
  ask: 'default',
  'accept-edits': 'acceptEdits',
  plan: 'plan',
  yolo: 'bypassPermissions',
};

const MODE_FROM_FLAG = new Map(
  Object.entries(NATIVE_MODE_FLAG).map(([app, flag]) => [flag, app as ApprovalMode]),
);

export interface NativeTiming {
  /** Wait after the paste before re-checking the screen and pressing Enter. */
  settleMs: number;
  /** How long UserPromptSubmit may take to confirm a delivered prompt (rule 5). */
  confirmMs: number;
  /** How long a `/command` gets before the screen decides (built-ins send no UserPromptSubmit). */
  commandConfirmMs: number;
  /** How long a prompt waits for the input box to be drawn when the screen is not readable yet. */
  screenWaitMs: number;
  /** How long a message stays queued behind Claude's startup/terminal dialogs before it fails. */
  queueMs: number;
  /** asyncRewake long-poll keep-alive. */
  rewakePollMs: number;
  /** After the last sub-agent stops: how long a queued restart waits (Claude often starts a turn on it). */
  relaunchGraceMs: number;
}

export const DEFAULT_TIMING: NativeTiming = {
  settleMs: 120,
  confirmMs: 5000,
  commandConfirmMs: 1200,
  screenWaitMs: 3000,
  queueMs: 30 * 60_000,
  rewakePollMs: 50_000,
  relaunchGraceMs: 1500,
};

export interface NativeDeps {
  terminals: TerminalService;
  hooks: HookRouter;
  log: Logger;
  /** `<dataDir>/claude-native`: per-session settings files and the hook relay. */
  stateDir: string;
  /** The daemon's data dir: W7's status-line shim writes `<dataDir>/usage/claude/<sessionId>.json`. */
  dataDir?: string;
  relayScript: string;
  /** `http://127.0.0.1:<port>` once the daemon listens. */
  baseUrl: () => string | null;
  launch: LaunchSpec;
  spawn?: typeof spawnPty;
  timing?: Partial<NativeTiming>;
  repoId?: string;
  onClosed?: () => void;
  /** A terminal dialog to answer and/or a queued message changed (`native.attention`). */
  onAttention?: (a: NativeAttention) => void;
  /** Terminal size before the view reports its own. */
  cols?: number;
  rows?: number;
}

interface PendingPermission {
  key: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  suggestions: unknown[];
  sink: BackendSink;
  resolve: (answer: unknown) => void;
}

interface PendWhy {
  reason: 'model' | 'effort' | 'mode';
  value: string;
  source?: { method: string; role: string };
}

interface Child {
  id: string;
  sink: BackendSink;
  /** Follows the sub-agent's own transcript file (subagent.ts); absent when its path is unknown. */
  tail?: TranscriptTail<SubagentEntry>;
  /** The final report shown from SubagentStop (text → item id) until the file's copy arrives. */
  fallbacks: Map<string, string>;
  /** Reply texts the file delivered, so SubagentStop's copy of the final report is not a duplicate. */
  seen: Set<string>;
  title: string;
  /** Started and not yet stopped: a restart now would kill it. */
  live: boolean;
}

const READY_STABLE_MS = 800;
/** After Esc / a withdrawn approval: how long to wait for hooks, and how long to watch the screen. */
const INTERRUPT_SETTLE_MS = 400;
const INTERRUPT_WATCH_MS = 3000;
/** Stop clicks within this window (and no hook in between) send no further Esc. */
const ESC_REPEAT_MS = 5000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * One Claude native session: the real interactive `claude` in a PTY, observed through hooks and
 * its transcript, written to only through the input gate (§4.3). Approvals go back through the
 * PermissionRequest hook reply; hub messages through asyncRewake; never as keystrokes.
 */
export class NativeSession implements BackendSession, HookTarget {
  readonly token = randomBytes(32).toString('base64url');
  readonly gate = new GateState();
  readonly #opts: BackendStartOptions;
  readonly #sink: BackendSink;
  readonly #deps: NativeDeps;
  readonly #timing: NativeTiming;
  readonly #log: Logger;
  readonly #terminalId = randomUUID();
  #claudeId: string;
  #resume: boolean;
  #mode: ApprovalMode;
  /** A mode picked mid-turn: the process still runs the old `--permission-mode` until it restarts when idle. */
  #modeRestart = false;
  /** A model / effort picked while sub-agents run: applied (with the mode) by one restart once none is left. */
  #pendModel: string | undefined;
  #pendEffort: string | undefined;
  /** What the queued restart shows as, who asked, and whether it may stop sub-agents. */
  #pendWhy: PendWhy | null = null;
  #pendForce = false;
  #pendDeferred = false;
  #flushTimer: ReturnType<typeof setTimeout> | null = null;
  #pty: Pty | null = null;
  #generation = 0;
  #screen: HeadlessScreen;
  #files: SessionFiles | null = null;
  #state: SessionState = 'starting';
  #closed = false;
  /** Prompts not yet typed into Claude, in order; Stop marks them dropped. */
  readonly #held = new Set<{ dropped: boolean }>();
  #promptChain: Promise<void> = Promise.resolve();
  /** The model alias in use: `--model` at launch, then `/model` switches (survives a restart). */
  #model: string | undefined;
  /** `--effort` level in use (survives a restart). */
  #effort: string | undefined;
  readonly #launchedAt = Date.now() - 1000;
  /** The message held until Claude's input box is free (a dialog or startup in the way). */
  #queued: { text: string; dropped: boolean } | null = null;
  #attention = 'null';
  /**
   * Turns in a row whose reply never reached us through the transcript, even after the turn
   * (Claude often writes the line just after Stop, so Stop's text comes first; that is normal).
   */
  #missedTurns = 0;
  #tailBroken = false;
  #attentionTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #transcript: TranscriptTail;
  #agentTextThisTurn = false;
  /** Replies shown from Stop's last_assistant_message, by text → item id, until the transcript has them. */
  readonly #fallbackTexts = new Map<string, string>();
  /** Replies shown from Stop that the transcript has not confirmed yet (this turn). */
  #unmatchedFallbacks = 0;
  readonly #perms = new Map<string, PendingPermission>();
  /** PreToolUse key → tool_use_id, to link a PermissionRequest (which has no id) to its tool call. */
  readonly #preTools = new Map<string, string>();
  /** Which transcript (main or a sub-agent's) each open tool call belongs to. */
  readonly #callSinks = new Map<string, BackendSink>();
  /** Bumped on every hook, so the interrupt watch can tell whether Claude reported anything since. */
  #hookSeq = 0;
  #interruptWatch = false;
  /** The last Esc that Stop sent, to turn repeated Stop clicks into one Esc. */
  #lastEsc: { at: number; hookSeq: number } | null = null;
  readonly #calls = new Map<string, ToolCall>();
  /** The one plan item (TodoWrite), replaced on every call. */
  #planId: string | null = null;
  /** Agent / Task tool calls whose sub-agent has not started yet (SubagentStart follows PreToolUse in order). */
  readonly #agentCalls: { id: string; input: Record<string, unknown> }[] = [];
  readonly #children = new Map<string, Child>();
  readonly #confirms = new Set<{ text: string; from: 'desktop' | 'device'; resolve: () => void }>();
  readonly #hubQueue: string[] = [];
  #rewakeWaiter: ((r: string | null | 'gone') => void) | null = null;
  #cols: number;
  #rows: number;

  constructor(opts: BackendStartOptions, sink: BackendSink, deps: NativeDeps) {
    this.#opts = opts;
    this.#sink = sink;
    this.#deps = deps;
    this.#timing = { ...DEFAULT_TIMING, ...deps.timing };
    this.#log = deps.log;
    this.#mode = opts.mode;
    this.#resume = Boolean(opts.resumeExternalId);
    this.#claudeId = opts.resumeExternalId ?? randomUUID();
    this.#cols = deps.cols ?? 120;
    this.#rows = deps.rows ?? 32;
    this.#screen = new HeadlessScreen(this.#cols, this.#rows);
    this.#model = opts.model;
    this.#effort = opts.effort;
    // A resume re-reads the whole transcript: those replies are already in the saved chat (appending
    // them again lands old messages after the newest prompt), unless history is being rebuilt.
    const skipOlder = Boolean(opts.resumeExternalId) && !opts.replayHistory;
    this.#transcript = new TranscriptTail((e) => {
      // Something was read: the tail is alive (recovers a view that fell back to the terminal).
      if (this.#tailBroken) this.#checkTranscript(false);
      if (skipOlder && Date.parse(e.at) < this.#launchedAt) return;
      // Only replies written since this launch (a resume re-reads older ones).
      if (e.model && Date.parse(e.at) >= this.#launchedAt) this.#noteModel(e.model);
      if (e.kind === 'agent') {
        this.#agentTextThisTurn = true;
        // Already shown from Stop's last_assistant_message (the transcript lagged behind the hook).
        const shown = this.#fallbackTexts.get(e.text.trim());
        if (shown) {
          this.#fallbackTexts.delete(e.text.trim());
          this.#unmatchedFallbacks = Math.max(0, this.#unmatchedFallbacks - 1);
          this.#missedTurns = 0;
          this.#checkTranscript();
          // Same reply, now with the model that wrote it (the turn header names it).
          if (e.model) this.#sink.item('replace', { ...e, id: shown, model: modelAlias(e.model) });
          return;
        }
        this.#sink.item('append', e.model ? { ...e, model: modelAlias(e.model) } : e);
        return;
      }
      const { model: _m, ...item } = e;
      this.#sink.item('append', item);
    });
  }

  get externalId(): string {
    return this.#claudeId;
  }

  get terminalId(): string {
    return this.#terminalId;
  }

  get screen(): HeadlessScreen {
    return this.#screen;
  }

  /* ------------------------------------------------------------------ launch */

  async launch(): Promise<void> {
    const base = this.#deps.baseUrl();
    if (!base) throw new RpcFailure('agent_failed', 'The hook endpoint is not ready yet');
    const hookUrl = `${base}/hooks/claude/${this.#opts.sessionId}`;
    const relay = relayRuntime(this.#deps.relayScript);
    const settings = buildSettings({
      hookUrl,
      relay,
      hub: !!this.#opts.hub,
      // W7: Claude's status-line JSON (5h/7d windows, context) → the usage strip. The shim
      // chains the user's own statusLine read-only, so their terminal footer stays theirs (D34).
      ...(this.#deps.dataDir
        ? {
            statusLine: statusLineFor(relay, {
              sessionId: this.#opts.sessionId,
              dataDir: this.#deps.dataDir,
              cwd: this.#opts.cwd,
            }),
          }
        : {}),
    });
    this.#files = await writeSessionFiles(
      path.join(this.#deps.stateDir, this.#opts.sessionId),
      settings,
      this.#opts.hub ? buildMcpConfig(this.#opts.hub) : null,
    );
    this.#deps.hooks.register(this.#opts.sessionId, this);
    this.#sink.externalId(this.#claudeId);
    this.#setState('starting', 'starting claude');
    this.#spawn();
  }

  #args(): string[] {
    const l = this.#deps.launch;
    const files = this.#files as SessionFiles;
    return [
      ...l.args,
      ...(this.#resume ? ['--resume', this.#claudeId] : ['--session-id', this.#claudeId]),
      '--settings',
      files.settings,
      ...(files.mcp ? ['--mcp-config', files.mcp] : []),
      '--permission-mode',
      NATIVE_MODE_FLAG[this.#mode],
      ...(this.#model ? ['--model', this.#model] : []),
      ...(this.#effort ? ['--effort', this.#effort] : []),
    ];
  }

  #spawn(): void {
    const gen = ++this.#generation;
    const l = this.#deps.launch;
    const env = {
      ...ptyEnv({ ...process.env, ...this.#opts.env }),
      ...(l.env ?? {}),
      [HOOK_TOKEN_ENV]: this.token,
    };
    const pty = (this.#deps.spawn ?? spawnPty)({
      command: l.command,
      args: this.#args(),
      cwd: this.#opts.cwd,
      env,
      cols: this.#cols,
      rows: this.#rows,
    });
    this.#pty = pty;
    this.#confirms.clear();
    this.gate.exited = false;
    this.gate.ready = false;
    pty.onData((d) => {
      if (gen !== this.#generation) return;
      this.#screen.write(d);
      this.#scheduleAttention();
    });
    void this.#watchReady(gen);
    pty.onExit(({ exitCode }) => {
      if (gen !== this.#generation) return;
      this.gate.exited = true;
      this.gate.ready = false;
      this.#confirms.clear();
      this.#failPending('cancelled');
      this.#interruptChildren('exit');
      this.#log.info('claude exited', { session: this.#opts.sessionId, exitCode });
      if (!this.#closed)
        this.#sink.exited(exitCode, exitCode ? `claude exited with code ${exitCode}` : undefined);
    });
    this.#deps.terminals.adopt(
      pty,
      {
        sessionId: this.#opts.sessionId,
        repoId: this.#deps.repoId ?? '',
        cwd: this.#opts.cwd,
        title: 'claude',
        cols: this.#cols,
        rows: this.#rows,
        onUserInput: (data) => {
          // xterm.js answers claude's terminal queries through the same channel: not typing.
          if (!isTerminalReport(data)) this.gate.lastKeyboardAt = Date.now();
          // Esc / Ctrl-C interrupt a turn, and Claude fires no Stop hook for that.
          if (data === '\x1b' || data.includes('\x03')) void this.#watchInterrupt();
        },
        onResize: (cols, rows) => {
          this.#cols = cols;
          this.#rows = rows;
          this.#screen.resize(cols, rows);
        },
      },
      this.#terminalId,
    );
  }

  /* ------------------------------------------------------------------ BackendSession */

  /**
   * Rules 1–6 of §4.3. Throws `conflict` with the reason when the gate is closed; never retries.
   * Writes are serialized. Plain follow-ups use Claude's live queue, and /btw opens a side panel.
   * Other slash commands wait for idle. Approvals and unreadable input still block terminal writes.
   */
  async prompt(
    text: string,
    from: 'desktop' | 'device',
    hooks?: { onStart?: () => void; images?: PromptImage[] },
  ): Promise<void> {
    let clean: string;
    try {
      // The TUI reads images from file paths in the prompt.
      const files = hooks?.images?.map((i) => i.path) ?? [];
      const note = files.length
        ? `\n\nAttached image${files.length > 1 ? 's' : ''}:\n${files.join('\n')}`
        : '';
      clean = sanitizePrompt(text + note, true).text;
    } catch (e) {
      throw new RpcFailure('bad_request', (e as Error).message);
    }
    const held = { dropped: false };
    const prev = this.#promptChain;
    let release = () => {};
    this.#promptChain = new Promise<void>((r) => {
      release = r;
    });
    this.#held.add(held);
    try {
      await prev;
      const waitForIdle = /^[!/]/.test(clean.trimStart()) && !isSideQuestion(clean);
      while (
        (this.#state === 'waiting' ||
          this.gate.dialogTools.size > 0 ||
          (waitForIdle && this.#state === 'running')) &&
        !this.#closed &&
        !held.dropped
      ) {
        await sleep(150);
      }
      if (held.dropped) throw notSent();
      await this.#inject(clean, from, held, hooks?.onStart);
    } finally {
      this.#held.delete(held);
      release();
    }
  }

  async #inject(
    clean: string,
    from: 'desktop' | 'device',
    held: { dropped: boolean },
    onStart: (() => void) | undefined,
  ): Promise<void> {
    const block = await this.#waitForInput(clean);
    if (held.dropped) throw notSent();
    if (block) throw new RpcFailure('conflict', BLOCK_MESSAGES[block], { gate: block });
    const sideQuestion = isSideQuestion(clean);
    const queuedInClaude = this.#state === 'running' && !sideQuestion;
    const generation = this.#generation;
    const keyboardAt = this.gate.lastKeyboardAt;
    this.gate.injecting = true;
    let confirm: { text: string; from: 'desktop' | 'device'; resolve: () => void } | null = null;
    let entered = false;
    try {
      const plan = planInjection(clean);
      const confirmed = new Promise<void>((resolve) => {
        confirm = { text: clean, from, resolve };
        this.#confirms.add(confirm);
      });
      const pty = this.#requirePty();
      if (plan.lead) pty.write(plan.lead);
      pty.write(plan.paste);
      await sleep(this.#timing.settleMs);
      const again = this.gate.check(await this.#screen.state(), Date.now(), 'enter');
      if (held.dropped) throw notSent();
      if (again) {
        throw new GateError(
          'dialog-after-paste',
          `${BLOCK_MESSAGES[again]}. Your text is in Claude’s input box but was not sent.`,
        );
      }
      this.#held.delete(held);
      this.#requirePty().write(plan.enter);
      entered = true;
      if (sideQuestion) {
        await this.#showSideAnswer(clean, generation, keyboardAt, onStart);
      } else {
        await this.#confirmSent(confirmed, clean, queuedInClaude, onStart);
      }
    } catch (e) {
      if (e instanceof RpcFailure) throw e;
      const ge = e as GateError;
      this.#log.warn('prompt not delivered', { session: this.#opts.sessionId, code: ge.code });
      throw new RpcFailure('agent_failed', ge.message, { gate: ge.code });
    } finally {
      // A prompt queued by Claude fires UserPromptSubmit only when Claude picks it up.
      if (confirm && (!queuedInClaude || !entered)) this.#confirms.delete(confirm);
      this.gate.injecting = false;
    }
  }

  /**
   * Did Enter go through? UserPromptSubmit says so for ordinary prompts, but Claude's built-in
   * commands (`/compact`, `/clear`, `/model`, …) never fire it. So the input box is the fallback:
   * emptied (or replaced by the command's own picker) means Claude took the text. Only text still
   * sitting in the box is a failure; a screen we can't read is reported as unknown, not as unsent.
   */
  async #confirmSent(
    confirmed: Promise<void>,
    text: string,
    queuedInClaude: boolean,
    onStart: (() => void) | undefined,
  ): Promise<void> {
    let hooked = false;
    void confirmed.then(() => {
      hooked = true;
    });
    const command = text.trimStart().startsWith('/');
    const t0 = Date.now();
    for (;;) {
      if (hooked) {
        onStart?.();
        return;
      }
      const waited = Date.now() - t0;
      // A slash command gets a short look: most never send the hook, so waiting the full time is pointless.
      if (
        waited >= this.#timing.confirmMs ||
        ((command || queuedInClaude) && waited >= this.#timing.commandConfirmMs)
      )
        break;
      await sleep(Math.min(100, this.#timing.confirmMs));
    }
    await sleep(0);
    if (hooked) {
      onStart?.();
      return;
    }
    const screen = await this.#screen.state();
    if (this.#closed) throw new GateError('not-confirmed', 'Claude exited before it took the message.');
    if (screen.input.found && screen.input.draft.trim() === '') {
      this.#log.info('prompt confirmed from screen', { session: this.#opts.sessionId, command });
      onStart?.();
      return;
    }
    if (command && screen.dialog !== null && !screen.input.draft.trim()) {
      onStart?.();
      return;
    }
    if (screen.input.found)
      throw new GateError(
        'not-confirmed',
        'Your text is still in Claude’s input box: Claude did not take it. Press Enter in the terminal, or clear it and send again.',
      );
    throw new GateError(
      'not-confirmed',
      'Could not tell whether Claude received this: check the terminal before sending it again.',
    );
  }

  async #showSideAnswer(
    command: string,
    generation: number,
    keyboardAt: number,
    onStart: (() => void) | undefined,
  ): Promise<void> {
    let opened = false;
    const started = Date.now();
    while (!this.#closed && !this.gate.exited && generation === this.#generation) {
      await this.#screen.flushed();
      const panel = readSideQuestion(this.#screen.rows(), command);
      if (panel && !opened) {
        opened = true;
        onStart?.();
      }
      if (panel?.answer) {
        this.#sink.item('append', {
          kind: 'system',
          id: randomUUID(),
          at: now(),
          level: 'info',
          code: 'claude-side-answer',
          text: panel.answer,
        });
        // The footer labels Esc as Close. Leave terminal control with anyone who has typed since send.
        if (
          !this.#closed &&
          this.gate.lastKeyboardAt === keyboardAt &&
          generation === this.#generation &&
          !this.gate.exited &&
          !this.gate.permissions.size &&
          !this.gate.elicitations.size &&
          !this.gate.dialogTools.size
        ) {
          this.#requirePty().write('\x1b');
        }
        return;
      }
      if (opened && !panel && analyzeScreen(this.#screen.rows()).input.found) return;
      if (Date.now() - started >= (opened ? 60_000 : this.#timing.confirmMs)) break;
      await sleep(100);
    }
    throw new GateError(
      'not-confirmed',
      opened
        ? 'Claude’s side answer is still in the terminal.'
        : 'Could not verify that Claude opened the side question.',
    );
  }

  /**
   * The gate's verdict before a write, waiting where waiting is safe (nothing is written meanwhile):
   * - Claude still starting, or a dialog on screen with no hook behind it (trust, the startup
   *   promos, pickers): the message is queued, the session shows `waiting` and the view a card,
   *   and it goes in by itself once the user has answered and the input box is free.
   * - An input box not drawn yet, or a key pressed in Claude's terminal a moment ago: brief.
   * A draft, an approval or a question from a hook still refuses at once (rules 1, 4).
   */
  async #waitForInput(text: string): Promise<GateBlock | null> {
    const q = { text, dropped: false };
    const t0 = Date.now();
    let transientSince = 0;
    try {
      for (;;) {
        if (this.#closed) return 'exited';
        const screen = await this.#screen.state();
        const block = this.gate.check(screen, Date.now());
        if (!block || block === 'exited') return block;
        if (q.dropped)
          throw Object.assign(new RpcFailure('conflict', 'The queued message was cancelled'), {
            cancelled: true,
          });
        const held = block === 'not-ready' || block === 'screen-dialog';
        const transient = block === 'screen-unknown' || block === 'typing';
        if (!held && !transient) return block;
        if (transient) {
          transientSince ||= Date.now();
          if (Date.now() - transientSince >= this.#timing.screenWaitMs) return block;
        } else transientSince = 0;
        if (held && Date.now() - t0 >= this.#timing.queueMs) return block;
        // Normal startup takes a moment: only a dialog, or a slow start, makes it a visible queue.
        if (!this.#queued && (screen.dialog !== null || Date.now() - t0 > 3000)) {
          this.#queued = q;
          this.#emitAttention();
        }
        if (this.#queued === q) {
          // The dialog card sits above the chat's composer (and above the TUI): point there.
          const line = screen.dialog
            ? 'Waiting for your answer'
            : 'Claude is starting: your message is queued';
          if (this.#state === 'starting') this.#setState('waiting', line);
        }
        await sleep(150);
      }
    } finally {
      if (this.#queued === q) {
        this.#queued = null;
        this.#emitAttention();
      }
    }
  }

  /** Current dialog / queued message, for a view that mounts later. */
  async attention(): Promise<NativeAttention> {
    return this.#readAttention();
  }

  #scheduleAttention(): void {
    if (this.#attentionTimer || this.#closed) return;
    this.#attentionTimer = setTimeout(() => {
      this.#attentionTimer = null;
      this.#emitAttention();
    }, 150);
  }

  #emitAttention(): void {
    if (!this.#deps.onAttention || this.#closed) return;
    void this.#readAttention().then((a) => {
      const key = JSON.stringify([a.dialog, a.queued, a.transcript]);
      if (key === this.#attention || this.#closed) return;
      this.#attention = key;
      this.#deps.onAttention?.(a);
    });
  }

  async #readAttention(): Promise<NativeAttention> {
    await this.#screen.flushed();
    const rows = this.#screen.rows();
    // Approvals and questions that come through hooks have their own cards (rail): not repeated here.
    const hooked = this.gate.permissions.size + this.gate.elicitations.size + this.gate.dialogTools.size > 0;
    const st = analyzeScreen(rows);
    const dialog = st.dialog && !hooked ? (parseDialog(rows) ?? { title: null, options: [] }) : null;
    return {
      sessionId: this.#opts.sessionId,
      terminalId: this.#pty ? this.#terminalId : null,
      dialog,
      queued: this.#queued?.text ?? null,
      transcript: this.#tailBroken ? 'broken' : 'ok',
    };
  }

  /**
   * SessionStart is skipped when the folder is trusted only after launch (hooks are held back
   * until trust; observed with claude 2.1.318). So readiness also comes from the screen: an empty
   * input box and no dialog, stable for a moment. UserPromptSubmit still confirms each delivery.
   */
  async #watchReady(gen: number): Promise<void> {
    let stableSince = 0;
    while (gen === this.#generation && !this.#closed && !this.gate.exited && !this.gate.ready) {
      const s = await this.#screen.state();
      if (s.input.found && !s.dialog && !s.input.draft) {
        stableSince ||= Date.now();
        if (Date.now() - stableSince >= READY_STABLE_MS && !this.gate.ready) {
          this.#log.info('ready from screen (no SessionStart seen)', { session: this.#opts.sessionId });
          this.gate.ready = true;
          if (this.#state === 'starting') this.#setState('idle', undefined);
          return;
        }
      } else stableSince = 0;
      await sleep(150);
    }
  }

  /** Esc interrupts a running turn. Never sent while idle: a double Esc opens Claude's rewind panel. */
  async cancel(): Promise<void> {
    // Messages waiting for this turn to end are never sent (the chat offers Send now / Discard).
    for (const h of this.#held) h.dropped = true;
    // A queued message is just dropped: Esc into a startup dialog could answer it (trust: "exit").
    if (this.#queued) {
      this.#queued.dropped = true;
      return;
    }
    if (this.#state !== 'running' && this.#state !== 'waiting') return;
    // One Esc per Stop, not per click: the app shows "running" until Claude's screen says
    // "Interrupted", and a second Esc at Claude's then-idle prompt opens its rewind panel.
    // Another Esc goes out only once Claude did something since (a hook) or a while passed.
    const now = Date.now();
    if (this.#lastEsc && this.#lastEsc.hookSeq === this.#hookSeq && now - this.#lastEsc.at < ESC_REPEAT_MS)
      return;
    this.#lastEsc = { at: now, hookSeq: this.#hookSeq };
    this.#requirePty().write('\x1b');
    void this.#watchInterrupt();
  }

  /**
   * Switch model mid-session. Not `/model`: in Claude 2.1.337 it also saves the model as the
   * user's default for new sessions (their CLI config, which we never change) and asks to confirm.
   * Instead claude restarts with `--resume --model <alias>` once idle (queued meanwhile, Stop drops
   * it), like a mode change. A draft in Claude's input box refuses (it would be lost).
   */
  async setModel(model: string, opts: RelaunchOpts = {}): Promise<void> {
    if (!/^[A-Za-z0-9._[\]-]{1,64}$/.test(model)) throw new RpcFailure('bad_request', 'Not a model name');
    if (model === this.#model) {
      this.#dropPending('model');
      return;
    }
    await this.#waitIdle(`switch to ${model}`);
    await this.#want('model', model, opts, 'switch model');
  }

  /**
   * Switch reasoning effort mid-session: restarts claude with `--resume --effort <level>` once idle, the
   * same way as a model switch (`/effort` would be typed into the TUI and may save a user default).
   */
  async setEffort(effort: string, opts: RelaunchOpts = {}): Promise<void> {
    if (!CLAUDE_EFFORTS.includes(effort)) throw new RpcFailure('bad_request', 'Not an effort level');
    if (effort === this.#effort) {
      this.#dropPending('effort');
      return;
    }
    await this.#waitIdle(`switch to ${effort} effort`);
    await this.#want('effort', effort, opts, 'switch effort');
  }

  /** The user picked the running value again: a queued change to something else is off. */
  #dropPending(reason: 'model' | 'effort'): void {
    if (reason === 'model') this.#pendModel = undefined;
    else this.#pendEffort = undefined;
    if (this.#pendWhy?.reason === reason) this.#pendWhy = null;
    if (!this.#hasPending()) this.#pendForce = false;
    this.#publishPending();
  }

  /** Records a model / effort change; restarts now, or queues it while sub-agents run (unless forced). */
  async #want(reason: 'model' | 'effort', value: string, opts: RelaunchOpts, what: string): Promise<void> {
    if (this.gate.injecting || this.#perms.size)
      throw new RpcFailure('conflict', `Wait until Claude is idle to ${what}`);
    const defer = !opts.force && this.#liveChildren().length > 0;
    if (!defer && this.#pty && !this.gate.exited && (await this.#screen.state()).input.draft)
      throw new RpcFailure('conflict', BLOCK_MESSAGES.draft, { gate: 'draft' });
    if (reason === 'model') this.#pendModel = value;
    else this.#pendEffort = value;
    this.#pendWhy = { reason, value, ...(opts.source ? { source: opts.source } : {}) };
    this.#pendForce = Boolean(opts.force);
    this.#flushPending(true);
  }

  #hasPending(): boolean {
    return this.#modeRestart || this.#pendModel !== undefined || this.#pendEffort !== undefined;
  }

  #liveChildren(): Child[] {
    return [...this.#children.values()].filter((c) => c.live);
  }

  #publishPending(): void {
    const w = this.#pendWhy;
    this.#sink.info({
      pendingRelaunch:
        w && this.#hasPending()
          ? { reason: w.reason, value: w.value, waitingOn: this.#liveChildren().length }
          : null,
    });
  }

  /**
   * Restarts for the queued model / effort / mode when nothing is in the way: no running sub-agent
   * (unless forced), and (unless `direct`) Claude idle. `direct` is the call that has already
   * waited for the turn itself.
   */
  #flushPending(direct = false): void {
    if (!this.#hasPending() || this.#closed || !this.#pty) return;
    const kids = this.#liveChildren();
    const force = this.#pendForce;
    const turnOver = direct || (this.#state === 'idle' && !this.#perms.size && !this.gate.injecting);
    if ((kids.length && !force) || !turnOver) {
      this.#pendDeferred = true;
      this.#publishPending();
      return;
    }
    const why: PendWhy = this.#pendWhy ?? { reason: 'mode', value: this.#mode };
    const entry: RelaunchEntry = {
      time: new Date().toISOString(),
      sessionId: this.#opts.sessionId,
      reason: why.reason,
      value: why.value,
      trigger: why.source ?? 'internal',
      children: kids.map((c) => ({ id: c.id, title: c.title })),
      deferred: this.#pendDeferred,
      forced: force,
    };
    const info: { model?: string; effort?: string } = {};
    if (this.#pendModel !== undefined) info.model = this.#model = this.#pendModel;
    if (this.#pendEffort !== undefined) info.effort = this.#effort = this.#pendEffort;
    this.#pendModel = this.#pendEffort = undefined;
    this.#modeRestart = false;
    this.#pendWhy = null;
    this.#pendForce = false;
    this.#pendDeferred = false;
    if (this.#flushTimer) clearTimeout(this.#flushTimer);
    this.#flushTimer = null;
    logRelaunch(this.#deps.dataDir, entry);
    this.#sink.info({ ...info, pendingRelaunch: null });
    this.#restart(
      why.reason === 'model'
        ? `restarting on ${why.value}`
        : why.reason === 'effort'
          ? `restarting on ${why.value} effort`
          : 'restarting in the new mode',
    );
  }

  /** A sub-agent ended: when it was the last one, the queued restart follows after a short grace. */
  #scheduleFlush(): void {
    this.#publishPending();
    if (!this.#hasPending() || this.#liveChildren().length) return;
    if (this.#flushTimer) clearTimeout(this.#flushTimer);
    this.#flushTimer = setTimeout(() => {
      this.#flushTimer = null;
      this.#flushPending();
    }, this.#timing.relaunchGraceMs);
  }

  /** Sub-agents a restart / exit is about to kill: stopped, not left "running", and the chat says so. */
  #interruptChildren(cause: 'restart' | 'exit' | 'close'): void {
    const kids = this.#liveChildren();
    if (!kids.length) return;
    const line =
      cause === 'restart' ? 'parent restarted' : cause === 'exit' ? 'parent exited' : 'parent closed';
    for (const c of kids) {
      c.live = false;
      c.tail?.stop();
      c.sink.state('stopped', `Interrupted (${line})`);
    }
    const by =
      cause === 'restart' ? 'a restart' : cause === 'exit' ? 'Claude exiting' : 'the session closing';
    const titles = kids.map((c) => c.title).join(', ');
    this.#sink.item('append', {
      kind: 'system',
      id: randomUUID(),
      at: now(),
      level: 'info',
      text: `${kids.length === 1 ? '1 sub-agent was' : `${kids.length} sub-agents were`} stopped by ${by}: ${titles}`,
    });
  }

  #restart(statusLine: string): void {
    if (!this.#pty || this.#closed) return;
    this.#interruptChildren('restart');
    const old = this.#pty;
    this.#generation += 1; // ignore the old process's exit
    old.kill();
    // The old process's rows (its dialogs included) must not outlive it in the gate's screen.
    this.#screen.write('\x1bc');
    this.#resume = true;
    this.gate.ready = false;
    this.#setState('starting', statusLine);
    this.#spawn();
  }

  /** Waits for the current turn to end before a command that must not land mid-turn (queued, cancellable). */
  async #waitIdle(text: string): Promise<void> {
    if (this.#state !== 'running' && this.#state !== 'waiting') return;
    const q = { text, dropped: false };
    this.#queued = q;
    this.#emitAttention();
    const end = Date.now() + this.#timing.queueMs;
    try {
      while ((this.#state === 'running' || this.#state === 'waiting') && !this.#closed) {
        if (q.dropped) throw new RpcFailure('conflict', 'The queued model switch was cancelled');
        if (Date.now() > end)
          throw new RpcFailure('conflict', 'Claude is still working: switch the model when it is done');
        await sleep(150);
      }
      if (q.dropped) throw new RpcFailure('conflict', 'The queued model switch was cancelled');
    } finally {
      if (this.#queued === q) {
        this.#queued = null;
        this.#emitAttention();
      }
    }
  }

  /** The transcript names the model behind each reply: follows a `/model` typed in the terminal. */
  #noteModel(id: string): void {
    // opusplan switches between Opus and Sonnet by itself: nothing to follow.
    if (this.#model === 'opusplan') return;
    const alias = modelAlias(id);
    const cur = this.#model;
    if (alias === cur || (cur && id.includes(cur))) return;
    this.#model = alias;
    this.#sink.info({ model: alias });
  }

  /**
   * Claude's mode is a launch flag (`--permission-mode`), so a mode change restarts claude with
   * `--resume` while it is idle. The user's own shift+tab in the terminal still works too.
   */
  async setMode(mode: ApprovalMode, opts: RelaunchOpts = {}): Promise<void> {
    if (mode === this.#mode && !(opts.force && this.#modeRestart)) return;
    this.#mode = mode;
    this.#pendWhy = { reason: 'mode', value: mode, ...(opts.source ? { source: opts.source } : {}) };
    this.#pendForce = Boolean(opts.force);
    this.#modeRestart = true;
    if (this.#state === 'running' || this.#state === 'waiting' || this.gate.injecting || this.#perms.size) {
      // Mid-turn: restarting would kill the turn, so the flag follows once Claude is idle. Yolo counts
      // at once: what is waiting for an answer is allowed, and so is every request until the restart.
      this.#pendDeferred = true;
      this.#publishPending();
      if (mode === 'yolo')
        for (const id of [...this.#perms.keys()]) {
          await this.respond(id, OPT_ALLOW);
          // The app's approval card goes away as if it had been answered (the hook already was).
          this.#sink.permissionGone(id, 'answered-elsewhere');
        }
      return;
    }
    this.#flushPending(true);
  }

  async respond(requestId: string, optionId: string): Promise<void> {
    const p = this.#perms.get(requestId);
    if (!p) throw new RpcFailure('conflict', 'Already answered in Claude’s terminal');
    let decision: Record<string, unknown>;
    if (optionId === OPT_ALLOW || optionId === OPT_ALWAYS) {
      decision = { behavior: 'allow' };
      // ExitPlanMode / AskUserQuestion only count as allowed with updatedInput (research §1).
      if (DIALOG_TOOLS.has(p.toolName)) decision.updatedInput = p.toolInput;
      if (optionId === OPT_ALWAYS && p.suggestions.length) {
        // Session only: "always" must never be written to the user's settings files (D34).
        decision.updatedPermissions = p.suggestions.map((s) => ({ ...obj(s), destination: 'session' }));
      }
    } else if (optionId === OPT_DENY) {
      decision = { behavior: 'deny', message: `Denied from ${APP_NAME}` };
    } else {
      throw new RpcFailure('bad_request', 'Unknown option');
    }
    this.#perms.delete(requestId);
    this.gate.permissions.delete(requestId);
    p.resolve({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
    if (this.#perms.size === 0) this.#setState('running');
  }

  /** Hub text (already in the registry's envelope) goes out through asyncRewake, never the keyboard. */
  async deliverHubMessage(text: string, _fromSessionId: string): Promise<void> {
    this.#hubQueue.push(text);
    this.#drainRewake();
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#interruptChildren('close');
    if (this.#flushTimer) clearTimeout(this.#flushTimer);
    if (this.#attentionTimer) clearTimeout(this.#attentionTimer);
    this.#deps.onClosed?.();
    this.#failPending('cancelled');
    this.#rewakeWaiter?.('gone');
    this.#rewakeWaiter = null;
    this.#transcript.stop();
    for (const c of this.#children.values()) c.tail?.stop();
    this.#deps.hooks.unregister(this.#opts.sessionId, this);
    this.#generation += 1;
    this.#pty?.kill();
    this.#deps.terminals.release(this.#terminalId);
    this.#screen.dispose();
    await this.#files?.remove().catch(() => {});
  }

  /* ------------------------------------------------------------------ hooks */

  /**
   * The user cycled Claude's mode in its own terminal (⇧⇥): every hook carries `permission_mode`,
   * so the app's mode pill follows. Claude modes with no app equivalent (auto, dontAsk) are ignored.
   */
  #followMode(raw: unknown): void {
    // A mode picked in the app is waiting for its restart: the old process still reports the old one.
    if (typeof raw !== 'string' || this.#modeRestart) return;
    const mode = MODE_FROM_FLAG.get(raw);
    if (!mode || mode === this.#mode) return;
    this.#mode = mode;
    this.#sink.info({ mode });
  }

  async onHook(p: HookPayload, signal: AbortSignal): Promise<unknown> {
    if (this.#closed) return {};
    this.#hookSeq += 1;
    this.#followMode(p.permission_mode);
    // Every hook carries the transcript path: pick it up from whichever arrives first.
    const tp = str(p.transcript_path);
    if (tp) this.#transcript.follow(tp);
    const ev = p.hook_event_name;
    switch (ev) {
      case 'SessionStart':
        return this.#onSessionStart(p);
      case 'UserPromptSubmit':
        return this.#onPrompt(p);
      case 'PreToolUse':
        return this.#onPreTool(p);
      case 'PermissionRequest':
        return this.#onPermission(p, signal);
      case 'PostToolUse':
      case 'PostToolUseFailure':
        return this.#onPostTool(p, ev === 'PostToolUseFailure');
      case 'Notification':
        if (p.notification_type === 'permission_prompt' && this.#perms.size === 0)
          this.#setState('waiting', 'needs you in the terminal');
        return {};
      case 'SubagentStart':
        return this.#onSubagentStart(p);
      case 'SubagentStop':
        return this.#onSubagentStop(p);
      case 'Stop':
        return this.#onStop(p);
      case 'StopFailure':
        this.#sink.item('append', {
          kind: 'system',
          id: randomUUID(),
          at: now(),
          level: 'error',
          text: oneLine(str(p.error) ?? 'Claude stopped with an error', 300),
        });
        this.#endTurn();
        this.#setState('error', 'stopped with an error');
        return {};
      case 'Elicitation':
        this.gate.elicitations.add(`${str(p.mcp_server_name) ?? ''}:${str(p.message) ?? ''}`);
        this.#setState('waiting', 'needs you in the terminal');
        return {};
      case 'ElicitationResult':
        this.gate.elicitations.clear();
        return {};
      case 'SessionEnd':
        this.gate.ready = false;
        this.#endTurn();
        return {};
      default:
        return {};
    }
  }

  async onRewake(signal: AbortSignal): Promise<string | null | 'gone'> {
    if (this.#closed) return 'gone';
    if (this.#hubQueue.length) return this.#hubQueue.splice(0).join('\n\n');
    // One waiter at a time: SessionStart and every Stop start a new one; the older one retires.
    this.#rewakeWaiter?.('gone');
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), this.#timing.rewakePollMs);
      const finish = (r: string | null | 'gone') => {
        clearTimeout(timer);
        if (this.#rewakeWaiter === finish) this.#rewakeWaiter = null;
        resolve(r);
      };
      signal.addEventListener('abort', () => finish('gone'));
      this.#rewakeWaiter = finish;
    });
  }

  #drainRewake(): void {
    if (!this.#rewakeWaiter || !this.#hubQueue.length) return;
    this.#rewakeWaiter(this.#hubQueue.splice(0).join('\n\n'));
  }

  #onSessionStart(p: HookPayload): unknown {
    const sid = str(p.session_id);
    if (sid && sid !== this.#claudeId) {
      this.#claudeId = sid;
      this.#sink.externalId(sid);
    }
    const tp = str(p.transcript_path);
    if (tp) this.#transcript.follow(tp);
    this.gate.clearDialogs();
    this.gate.ready = true;
    this.#resume = true; // any later restart continues this conversation
    this.#setState('idle', undefined);
    return {};
  }

  #onPrompt(p: HookPayload): unknown {
    const prompt = str(p.prompt) ?? '';
    const side = [...this.#confirms].find((c) => isSideQuestion(c.text) && promptMatches(c.text, prompt));
    if (side) {
      side.resolve();
      this.#confirms.delete(side);
      return {};
    }
    const tp = str(p.transcript_path);
    if (tp) this.#transcript.follow(tp);
    // The last turn's reply never showed up in the transcript, even late.
    if (this.#unmatchedFallbacks > 0) this.#missedTurns += 1;
    this.#unmatchedFallbacks = 0;
    this.#agentTextThisTurn = false;
    // Not cleared: a queued prompt is submitted right after Stop, before the transcript has caught up
    // with the reply Stop showed; clearing here made that late line a second copy after the prompt.
    this.#checkTranscript(false);
    this.#setState('running', 'thinking');
    if (isSyntheticPrompt(prompt)) {
      // Not typed by the user: a muted line that also ends the previous turn in the chat, so the
      // reply before it is not folded away as an in-between note of the notification's turn.
      this.#sink.item('append', {
        kind: 'system',
        id: randomUUID(),
        at: now(),
        level: 'info',
        text: 'A background task finished',
        code: 'task-notification',
      });
      return {};
    }
    let source: 'desktop' | 'device' = 'desktop';
    let text = prompt;
    for (const c of this.#confirms) {
      if (promptMatches(c.text, prompt)) {
        source = c.from;
        text = c.text.trimStart();
        c.resolve();
        this.#confirms.delete(c);
        // The registry already recorded this prompt when session.prompt came in.
        return {};
      }
    }
    // Typed straight into the terminal.
    this.#sink.item('append', { kind: 'user', id: randomUUID(), at: now(), text, source });
    return {};
  }

  #sinkFor(agentId: string | undefined): { sink: BackendSink; sessionId: string } {
    const child = agentId ? this.#children.get(agentId) : undefined;
    return child
      ? { sink: child.sink, sessionId: child.id }
      : { sink: this.#sink, sessionId: this.#opts.sessionId };
  }

  #onPreTool(p: HookPayload): unknown {
    const name = str(p.tool_name) ?? 'tool';
    const input = obj(p.tool_input);
    const id = str(p.tool_use_id) ?? randomUUID();
    const agentId = str(p.agent_id);
    const { sink, sessionId } = this.#sinkFor(agentId);
    const fp = toolPath(input);
    const call: ToolCall = {
      id,
      sessionId,
      kind: toolKind(name),
      title: toolTitle(name, input, this.#opts.cwd, true),
      status: 'running',
      locations: fp ? [{ path: fp }] : undefined,
      changes: toolChanges(name, input, this.#opts.cwd),
      startedAt: now(),
    };
    this.#calls.set(id, call);
    if (name === 'Agent' || name === 'Task') this.#agentCalls.push({ id, input });
    this.#preTools.set(toolKey(agentId, name, input), id);
    if (DIALOG_TOOLS.has(name)) this.gate.dialogTools.set(id, name);
    this.#callSinks.set(id, sink);
    emitTool(sink, call);
    const plan = planFromTodos(name, input);
    if (plan && plan.length > 0 && !agentId) {
      const item = { kind: 'plan' as const, id: this.#planId ?? randomUUID(), at: now(), entries: plan };
      sink.item(this.#planId ? 'replace' : 'append', item);
      this.#planId = item.id;
    }
    if (!agentId)
      this.#setState(this.#perms.size ? 'waiting' : 'running', toolTitle(name, input, this.#opts.cwd));
    return {};
  }

  #onPermission(p: HookPayload, signal: AbortSignal): Promise<unknown> | unknown {
    const name = str(p.tool_name) ?? 'tool';
    const input = obj(p.tool_input);
    const agentId = str(p.agent_id);
    // AskUserQuestion needs the user's answers, which only the terminal can give.
    if (name === 'AskUserQuestion') return {};
    // Switched to Yolo mid-turn: the running process still asks; answer for the user until it restarts.
    if (this.#mode === 'yolo' && this.#modeRestart) {
      const decision: Record<string, unknown> = { behavior: 'allow' };
      if (DIALOG_TOOLS.has(name)) decision.updatedInput = input;
      return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
    }
    const key = toolKey(agentId, name, input);
    const toolCallId = this.#preTools.get(key);
    const suggestions = Array.isArray(p.permission_suggestions) ? p.permission_suggestions : [];
    const id = randomUUID();
    const cwd = str(p.cwd) ?? this.#opts.cwd;
    const fp = toolPath(input);
    const kind = permissionKind(name, input, this.#opts.cwd);
    const title =
      name === 'ExitPlanMode'
        ? 'Approve Claude’s plan?'
        : kind === 'shell'
          ? 'Allow this command?'
          : kind === 'network'
            ? 'Allow network access?'
            : kind === 'outside-repo'
              ? 'Allow access outside the repo?'
              : `Allow ${toolTitle(name, input, this.#opts.cwd)}?`;
    const call = toolCallId ? this.#calls.get(toolCallId) : undefined;
    const target = this.#sinkFor(agentId);
    if (call) {
      call.status = 'awaiting-permission';
      emitTool(target.sink, { ...call });
    }
    return new Promise((resolve) => {
      const entry: PendingPermission = {
        key,
        toolName: name,
        toolInput: input,
        suggestions,
        sink: target.sink,
        resolve,
      };
      this.#perms.set(id, entry);
      this.gate.permissions.add(id);
      signal.addEventListener('abort', () => {
        // Claude closed the request: the terminal answered No/Esc, or the hook timed out.
        if (this.#perms.get(id) !== entry) return;
        this.#gone(id, 'answered-elsewhere');
        resolve({});
        void this.#watchInterrupt();
      });
      this.#sink.permission({
        id,
        toolCallId,
        agentId,
        title,
        kind,
        detail: {
          command: str(input.command),
          cwd,
          url: str(input.url),
          paths: fp ? [fp] : undefined,
          tool: name,
        },
        options: permissionOptions(suggestions.length > 0),
        source: 'claude-hook',
        createdAt: now(),
      });
      this.#setState('waiting', 'needs you');
    });
  }

  #onPostTool(p: HookPayload, failed: boolean): unknown {
    const name = str(p.tool_name) ?? 'tool';
    const input = obj(p.tool_input);
    const agentId = str(p.agent_id);
    const key = toolKey(agentId, name, input);
    // Terminal said Yes: the hook is not cancelled and its late answer is ignored (research §1).
    for (const [id, perm] of this.#perms) {
      if (perm.key === key) {
        this.#gone(id, 'answered-elsewhere');
        perm.resolve({});
        break;
      }
    }
    const id = str(p.tool_use_id) ?? this.#preTools.get(key);
    this.#preTools.delete(key);
    if (id) this.gate.dialogTools.delete(id);
    const call = id ? this.#calls.get(id) : undefined;
    if (call) {
      this.#calls.delete(call.id);
      this.#callSinks.delete(call.id);
      const done: ToolCall = {
        ...call,
        status: failed ? (p.is_interrupt === true ? 'cancelled' : 'failed') : 'completed',
        output: failed ? (str(p.error) ?? call.output) : (responseText(p.tool_response) ?? call.output),
        endedAt: now(),
      };
      const changes = failed ? undefined : changesFromResponse(name, input, p.tool_response, this.#opts.cwd);
      if (changes) done.changes = changes;
      emitTool(this.#sinkFor(agentId).sink, done);
    }
    if (!agentId && this.#perms.size === 0 && this.#state === 'waiting')
      this.#setState('running', 'thinking');
    return {};
  }

  #onSubagentStart(p: HookPayload): unknown {
    const agentId = str(p.agent_id);
    if (!agentId || this.#children.has(agentId)) return {};
    const agentType = str(p.agent_type);
    const at = this.#agentCalls.findIndex(
      (c) => (str(c.input.subagent_type) ?? 'general-purpose') === (agentType ?? 'general-purpose'),
    );
    const input = at >= 0 ? (this.#agentCalls.splice(at, 1)[0]?.input ?? {}) : {};
    const model = str(input.model);
    const title = subagentTitle({ ...pick(input), agentType });
    const childId = this.#sink.subSession(agentId, title, {
      ...(agentType ? { agentType } : {}),
      ...(model ? { model: modelAlias(model) } : {}),
      ...(str(input.effort) ? { effort: str(input.effort) as string } : {}),
    });
    const sink = this.#sink.childSink(childId);
    const child: Child = { id: childId, sink, fallbacks: new Map(), seen: new Set(), title, live: true };
    this.#children.set(agentId, child);
    // The sub-agent's own transcript: its task prompt, replies and thinking (tool cards come from hooks).
    const tp = this.#transcript.path;
    if (tp) {
      child.tail = new TranscriptTail<SubagentEntry>(
        (e) => this.#onChildEntry(child, e),
        400,
        parseSubagentLine,
      );
      child.tail.follow(subagentFile(subagentDirFor(tp), agentId));
    }
    sink.state('running');
    if (this.#hasPending()) this.#publishPending();
    const tp0 = this.#transcript.path;
    // No tool input matched: Claude's own meta.json (written at spawn) has the description and model.
    if (tp0 && !input.description && !input.prompt) {
      void readSubagentMeta(subagentDirFor(tp0), agentId).then((m) => {
        if (!m) return;
        const metaTitle = m.description ? subagentTitle({ description: m.description }) : undefined;
        if (metaTitle) child.title = metaTitle;
        sink.info({
          ...(metaTitle ? { title: metaTitle } : {}),
          ...(m.model ? { model: modelAlias(m.model) } : {}),
        });
      });
    }
    return {};
  }

  #onChildEntry(child: Child, e: SubagentEntry): void {
    if (e.kind === 'tool_use' || e.kind === 'tool_result') return;
    if (e.kind === 'user') {
      child.sink.item('append', { kind: 'user', id: e.id, at: e.at, text: e.text, source: 'desktop' });
      return;
    }
    const { model, ...item } = e;
    if (e.kind === 'thought') {
      child.sink.item('append', item);
      return;
    }
    child.seen.add(e.text.trim());
    const shown = child.fallbacks.get(e.text.trim());
    if (shown) {
      // Already shown from SubagentStop (the file lagged behind the hook): same reply, same item.
      child.fallbacks.delete(e.text.trim());
      child.sink.item('replace', { ...item, id: shown, ...(model ? { model: modelAlias(model) } : {}) });
      return;
    }
    child.sink.item('append', { ...item, ...(model ? { model: modelAlias(model) } : {}) });
  }

  async #onSubagentStop(p: HookPayload): Promise<unknown> {
    const agentId = str(p.agent_id);
    const child = agentId ? this.#children.get(agentId) : undefined;
    if (!child) return {};
    const file = str(p.agent_transcript_path);
    if (file && child.tail?.path !== file) {
      child.tail ??= new TranscriptTail<SubagentEntry>(
        (e) => this.#onChildEntry(child, e),
        400,
        parseSubagentLine,
      );
      child.tail.follow(file);
    }
    await child.tail?.poll();
    child.tail?.stop();
    // The final report (what the parent's Task call returns): from the file when it had it, else from the hook.
    const last = str(p.last_assistant_message);
    if (last?.trim() && !child.seen.has(last.trim())) {
      const id = randomUUID();
      child.fallbacks.set(last.trim(), id);
      child.sink.item('append', { kind: 'agent', id, at: now(), text: last });
    }
    child.sink.state('done');
    child.live = false;
    this.#scheduleFlush();
    return {};
  }

  async #onStop(p: HookPayload): Promise<unknown> {
    await this.#transcript.poll();
    const last = str(p.last_assistant_message);
    // Fallback when the transcript can't be read (format changed, file missing).
    if (!this.#agentTextThisTurn && last?.trim()) {
      const item: ChatItem = {
        kind: 'agent',
        id: randomUUID(),
        at: now(),
        text: last,
        ...(this.#model ? { model: this.#model } : {}),
      };
      this.#fallbackTexts.set(last.trim(), item.id);
      this.#unmatchedFallbacks += 1;
      if (this.#fallbackTexts.size > 20)
        this.#fallbackTexts.delete(this.#fallbackTexts.keys().next().value as string);
      this.#sink.item('append', item);
    } else if (this.#agentTextThisTurn) this.#missedTurns = 0;
    this.#checkTranscript();
    this.#endTurn();
    this.#setState('idle', undefined);
    return {};
  }

  /**
   * Esc, Ctrl-C or No in Claude's own dialog interrupt the turn without a Stop hook. When no hook
   * follows and the screen shows Claude's "Interrupted" line over an empty input box, the turn is
   * over: open tool calls become cancelled and the session goes idle.
   */
  async #watchInterrupt(): Promise<void> {
    if (this.#interruptWatch || (this.#state !== 'running' && this.#state !== 'waiting')) return;
    this.#interruptWatch = true;
    try {
      const seq = this.#hookSeq;
      const until = Date.now() + INTERRUPT_WATCH_MS;
      await sleep(INTERRUPT_SETTLE_MS);
      while (Date.now() < until && !this.#closed) {
        if (this.#hookSeq !== seq || (this.#state !== 'running' && this.#state !== 'waiting')) return;
        const st = await this.#screen.state();
        const tail = this.#screen
          .rows()
          .map((r) => r.text)
          .filter((t) => t.trim())
          .slice(-12)
          .join('\n');
        if (st.input.found && !st.dialog && /\bInterrupted\b/.test(tail)) {
          this.#cancelOpenCalls();
          this.#endTurn();
          await this.#transcript.poll();
          this.#setState('idle', 'interrupted');
          return;
        }
        await sleep(200);
      }
    } finally {
      this.#interruptWatch = false;
    }
  }

  #cancelOpenCalls(): void {
    for (const call of this.#calls.values()) {
      const sink = this.#callSinks.get(call.id) ?? this.#sink;
      emitTool(sink, { ...call, status: 'cancelled', endedAt: now() });
    }
    this.#calls.clear();
    this.#agentCalls.length = 0;
    this.#callSinks.clear();
  }

  /** A turn ended: no dialog can still be open, and stale approval cards are withdrawn. */
  #endTurn(): void {
    this.#failPending('cancelled');
    this.gate.clearDialogs();
    this.#preTools.clear();
  }

  #failPending(outcome: 'answered-elsewhere' | 'cancelled'): void {
    for (const [id, perm] of [...this.#perms]) {
      this.#gone(id, outcome);
      perm.resolve({});
    }
  }

  #gone(id: string, outcome: 'answered-elsewhere' | 'cancelled'): void {
    this.#perms.delete(id);
    this.gate.permissions.delete(id);
    this.#sink.permissionGone(id, outcome);
    if (this.#perms.size === 0 && this.#state === 'waiting') this.#setState('running', 'thinking');
  }

  #setState(state: SessionState, statusLine?: string): void {
    this.#state = state;
    this.#sink.state(state, statusLine);
    // The turn is over: now a mode / model / effort picked mid-turn can become a launch flag.
    if (state === 'idle' && this.#hasPending()) queueMicrotask(() => this.#flushPending());
  }

  /** The chat view is built from the transcript: when it cannot be followed, the view shows the TUI. */
  #checkTranscript(turnEnded = true): void {
    // No path yet is "not known yet" until a turn has ended: a new session starts as a chat.
    // Likewise an unreadable file: Claude creates it only with the first prompt, so a session left
    // idle for over 10 s has a followed path that does not exist yet. That is not a failure until a
    // turn has ended (and it recovers on its own, see the entry callback).
    const broken =
      (turnEnded && (!this.#transcript.path || this.#transcript.failing)) || this.#missedTurns >= 2;
    if (broken === this.#tailBroken) return;
    this.#tailBroken = broken;
    if (broken) this.#log.warn('native: transcript not readable, chat view falls back to the terminal');
    this.#emitAttention();
  }

  #requirePty(): Pty {
    if (!this.#pty || this.gate.exited) throw new GateError('exited', BLOCK_MESSAGES.exited);
    return this.#pty;
  }
}

/** The registry only relays `toolCall` as an event; the transcript item is the backend's job (as in ACP). */
function emitTool(sink: BackendSink, call: ToolCall): void {
  sink.toolCall(call);
  sink.item('append', { kind: 'tool', id: `tool:${call.id}`, at: call.startedAt, toolCall: call });
}

/** Stop came before this prompt reached Claude: the registry marks it "Not sent" (W2's contract). */
function notSent(): Error {
  return Object.assign(new RpcFailure('conflict', 'Not sent: you stopped the turn first'), {
    cancelled: true,
  });
}

function pick(input: Record<string, unknown>): { description?: string; prompt?: string } {
  const description = str(input.description);
  const prompt = str(input.prompt);
  return { ...(description ? { description } : {}), ...(prompt ? { prompt } : {}) };
}

/** `claude-haiku-5-5` → `haiku` (the chips and turn headers speak aliases); unknown ids stay as they are. */
function modelAlias(id: string): string {
  return CLAUDE_MODEL_ALIASES.find((a) => a.id !== 'opusplan' && id.includes(`-${a.id}-`))?.id ?? id;
}
