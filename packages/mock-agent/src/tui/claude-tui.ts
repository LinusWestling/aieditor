/**
 * `mock-agent claude-tui`: a fake interactive `claude` for the PTY (ARCHITECTURE §7.2).
 *
 * Accepts the daemon's flags (`--session-id`, `--settings`, `--mcp-config`, `--permission-mode`,
 * `--resume`, `--model`, `-- <prompt>`), draws a Claude Code 2.x-like screen, fires the documented
 * hooks, writes a transcript, runs the status line command, and calls hub tools over MCP.
 *
 * It reproduces the research's dangerous input behaviours (paste + Enter approves an open dialog,
 * leading `!` runs shell, leading `/` runs a command, draft + paste merge, plain keystrokes are cut)
 * without doing anything for real: each one is appended to the gate-violation log `$MOCK_LOG`.
 * Text typed key by key (the user in the terminal drawer) is never a violation; pasted text is
 * what the daemon sends, so that is what the log is about.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { APP_NAME } from '@aieditor/shared';
import { hubBranch } from '../acp/extensions.ts';
import { fillArgs, type McpCallResult, McpClient } from '../acp/hubClient.ts';
import { isMutating } from '../acp/runner.ts';
import type { McpServerSpec } from '../acp/session.ts';
import { CONTEXT_SIZE, initialUsage, type UsageState } from '../acp/usage.ts';
import { applyEdit, deleteFile, OutsideCwdError, readText } from '../files.ts';
import { type Action, personaFor } from '../personas.ts';
import { pickScenario, type Step } from '../scenarios.ts';
import { allowedBySettings, HookRunner, loadJsonArg, runStatusLine, type Settings } from './hooks.ts';
import { hasControl, type KeyEvent, KeyParser } from './keys.ts';
import { Screen, sgr } from './screen.ts';
import { MOCK_CLAUDE_VERSION, readChat, Transcript, transcriptPath } from './transcript.ts';

export interface TuiIo {
  stdin: Readable & { isTTY?: boolean; setRawMode?: (on: boolean) => void };
  stdout: Writable;
  stderr: Writable;
  env: NodeJS.ProcessEnv;
  cwd: string;
  exit(code: number): void;
}

/** W3's `LONG_PASTE_LEAD` (daemon claude-native/gate.ts), kept in step by claude-native-mock.test.ts. */
export const DAEMON_LONG_PASTE_LEAD = 'Do what the pasted text asks: ';

const MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions', 'auto'] as const;
type ModeId = (typeof MODES)[number];
const MODE_LABEL: Record<ModeId, string> = {
  default: '',
  acceptEdits: '⏵⏵ accept edits on',
  plan: '⏸ plan mode on',
  bypassPermissions: '⏵⏵ bypass permissions on',
  auto: '⏵⏵ auto mode on',
};
const MODEL = { id: 'claude-opus-5-5', display_name: 'Opus 5.5' };
const SLASH = [
  ['/clear', 'Clear conversation history and free up context'],
  ['/compact', 'Clear history but keep a summary in context'],
  ['/help', 'Show help and available commands'],
  ['/login', 'Sign in with your Anthropic account'],
  ['/model', 'Set the AI model for Claude Code'],
  ['/status', 'Show Claude Code status'],
  ['/exit', 'Exit the REPL'],
] as const;

interface Dialog {
  kind: 'permission' | 'trust' | 'plan' | 'question';
  lines: string[];
  options: string[];
  selected: number;
  /** Options that approve something (stray input confirming one of these is a violation). */
  approving: number[];
  /** A paste arrived while this dialog was open. */
  pasteSeen: boolean;
  resolve(choice: number): void;
}

interface Submission {
  text: string;
  pasted: boolean;
  merged: boolean;
}

class Interrupted extends Error {}

function parseArgs(argv: string[]) {
  const o: Record<string, string | boolean> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    const eq = a.match(/^(--[a-z-]+)=(.*)$/);
    if (eq) o[eq[1] as string] = eq[2] as string;
    else if (a.startsWith('--')) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        o[a] = next;
        i++;
      } else o[a] = true;
    } else rest.push(a);
  }
  return { opts: o, prompt: rest.join(' ').trim() };
}

function mcpServersFrom(config: unknown, env: NodeJS.ProcessEnv): McpServerSpec[] {
  const servers =
    (config as { mcpServers?: Record<string, Record<string, unknown>> } | null)?.mcpServers ?? {};
  const expand = (v: string) => v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, n: string) => env[n] ?? '');
  return Object.entries(servers).map(([name, s]) => {
    const spec: McpServerSpec = { name };
    if (typeof s.type === 'string') spec.type = s.type as McpServerSpec['type'];
    if (typeof s.url === 'string') spec.url = expand(s.url);
    if (typeof s.command === 'string') spec.command = s.command;
    if (Array.isArray(s.args)) spec.args = s.args.map(String);
    if (s.headers && typeof s.headers === 'object')
      spec.headers = Object.entries(s.headers as Record<string, string>).map(([k, v]) => ({
        name: k,
        value: expand(v),
      }));
    if (s.env && typeof s.env === 'object')
      spec.env = Object.entries(s.env as Record<string, string>).map(([k, v]) => ({
        name: k,
        value: expand(v),
      }));
    if (!spec.type) spec.type = spec.url ? 'http' : 'stdio';
    return spec;
  });
}

export async function runClaudeTui(argv: string[], io?: Partial<TuiIo>): Promise<ClaudeTui> {
  const full: TuiIo = {
    stdin: io?.stdin ?? process.stdin,
    stdout: io?.stdout ?? process.stdout,
    stderr: io?.stderr ?? process.stderr,
    env: io?.env ?? process.env,
    cwd: io?.cwd ?? process.cwd(),
    exit: io?.exit ?? ((code) => process.exit(code)),
  };
  const tui = new ClaudeTui(argv, full);
  await tui.start();
  return tui;
}

export class ClaudeTui {
  readonly sessionId: string;
  readonly cwd: string;
  readonly persona = personaFor('claude', 'claude-native');
  #io: TuiIo;
  #screen: Screen;
  #keys = new KeyParser();
  #settings: Settings | null;
  #hooks: HookRunner;
  #mcp: McpServerSpec[];
  #mcpClients = new Map<string, McpClient>();
  #hubSaved: Record<string, unknown> = {};
  #mode: ModeId;
  #speed: number;
  #transcript: Transcript;
  #resume: boolean;
  #initialPrompt: string;
  #usage: UsageState = initialUsage();
  #apiKey: boolean;
  #remembered = new Set<string>();
  #turn = 0;
  #startedAt = Date.now();
  #linesAdded = 0;
  #linesRemoved = 0;
  #authFailed = false;

  // UI state
  #draft = '';
  #draftPasted = false;
  #draftMerged = false;
  #stash: string | null = null;
  #dialog: Dialog | null = null;
  #busy = false;
  #spinner = '';
  #queue: { sub: Submission; origin: 'human' | 'task-notification' }[] = [];
  #abort: AbortController | null = null;
  #statusText = '';
  #statusTimer: NodeJS.Timeout | null = null;
  #sessionStarted = false;
  #ctrlCAt = 0;
  #exiting = false;
  #idle: Promise<void> = Promise.resolve();
  #idleResolve: (() => void) | null = null;

  constructor(argv: string[], io: TuiIo) {
    this.#io = io;
    const { opts, prompt } = parseArgs(argv);
    this.cwd = io.cwd;
    this.#screen = new Screen(io.stdout);
    const speed = Number(io.env.MOCK_SPEED ?? '1');
    this.#speed = Number.isFinite(speed) && speed >= 0 ? speed : 1;
    this.#settings = loadJsonArg<Settings>(opts['--settings'] as string | undefined);
    this.#mcp = mcpServersFrom(loadJsonArg(opts['--mcp-config'] as string | undefined), io.env);
    const mode = (opts['--permission-mode'] as string | undefined) ?? this.persona.defaultModeId;
    this.#mode = (MODES as readonly string[]).includes(mode) ? (mode as ModeId) : 'default';
    const resume = opts['--resume'];
    this.#resume = typeof resume === 'string';
    this.sessionId =
      typeof resume === 'string' ? resume : ((opts['--session-id'] as string | undefined) ?? randomUUID());
    this.#initialPrompt = prompt;
    this.#apiKey = io.env.MOCK_CLAUDE_LOGIN === 'api-key';
    this.#transcript = new Transcript(
      transcriptPath(io.env, this.cwd, this.sessionId),
      this.sessionId,
      this.cwd,
    );
    this.#hooks = new HookRunner({
      settings: this.#settings,
      cwd: this.cwd,
      env: io.env,
      onRewake: (text) => this.#wake(text),
    });
  }

  /* ---------------- lifecycle ---------------- */

  async start(): Promise<void> {
    const { stdin, stdout } = this.#io;
    if (stdin.isTTY && stdin.setRawMode) stdin.setRawMode(true);
    stdout.write('\x1b[?2004h'); // bracketed paste on
    stdin.setEncoding?.('utf8');
    stdin.on('data', (d: string | Buffer) => this.#onData(String(d)));
    stdin.on('end', () => void this.quit('other'));

    this.#screen.print(
      `${sgr.orange('✻')} Welcome to ${sgr.bold('Claude Code')} ${sgr.dim(`(mock ${MOCK_CLAUDE_VERSION})`)}`,
      '',
      sgr.dim(`  cwd: ${this.cwd}`),
      '',
    );
    if (!this.#trusted()) {
      const choice = await this.#ask({
        kind: 'trust',
        lines: [
          sgr.bold('Do you trust the files in this folder?'),
          '',
          `  ${this.cwd}`,
          '',
          sgr.dim('  Claude Code may read, write, or execute files contained in this directory.'),
          '',
        ],
        options: ['Yes, proceed', 'No, exit'],
        approving: [0],
        footer: 'Enter to confirm · Esc to exit',
      });
      if (choice !== 0) {
        this.#io.exit(1);
        return;
      }
      this.#trust();
    }
    this.#hooks.trusted = true;
    await this.#hooks.fire(
      'SessionStart',
      { ...this.#common(), source: this.#resume ? 'resume' : 'startup', model: MODEL.id },
      { target: this.#resume ? 'resume' : 'startup' },
    );
    this.#sessionStarted = true;
    if (this.#resume) {
      for (const m of readChat(this.#transcript.path).slice(-20))
        this.#screen.print(m.role === 'user' ? sgr.dim(`> ${m.text}`) : `${sgr.cyan('⏺')} ${m.text}`, '');
    }
    this.#refreshStatus();
    this.#render();
    // `claude -- "…"`: submitted as typed text; a leading `!` stays ordinary text.
    if (this.#initialPrompt)
      void this.#submit({ text: this.#initialPrompt, pasted: false, merged: false }, true);
  }

  async quit(reason: string, code = 0): Promise<void> {
    if (this.#exiting) return;
    this.#exiting = true;
    this.#abort?.abort();
    await Promise.race([
      this.#hooks.fire('SessionEnd', { ...this.#common(), reason }),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    for (const c of this.#mcpClients.values()) c.close();
    this.#io.stdout.write('\x1b[?2004l\r\n');
    if (this.#io.stdin.isTTY && this.#io.stdin.setRawMode) this.#io.stdin.setRawMode(false);
    this.#io.exit(code);
  }

  /** Resolves when no turn is running and nothing is queued (tests). */
  idle(): Promise<void> {
    return this.#idle;
  }

  get mode(): string {
    return this.#mode;
  }

  get dialogOpen(): boolean {
    return this.#dialog !== null;
  }

  get draft(): string {
    return this.#draft;
  }

  get transcriptPath(): string {
    return this.#transcript.path;
  }

  #trustFile(): string {
    const dir = this.#io.env.MOCK_STATE_DIR || path.join(os.tmpdir(), `${APP_NAME}-mock-agent`);
    return path.join(dir, 'claude-tui-trust.json');
  }

  #trusted(): boolean {
    if (this.#io.env.MOCK_TRUST === '1') return true;
    try {
      return (JSON.parse(readFileSync(this.#trustFile(), 'utf8')) as string[]).includes(this.cwd);
    } catch {
      return false;
    }
  }

  #trust(): void {
    const f = this.#trustFile();
    let list: string[] = [];
    try {
      list = JSON.parse(readFileSync(f, 'utf8')) as string[];
    } catch {
      list = [];
    }
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify([...new Set([...list, this.cwd])]));
  }

  #common(): Record<string, unknown> {
    return {
      session_id: this.sessionId,
      transcript_path: this.#transcript.path,
      cwd: this.cwd,
      permission_mode: this.#mode,
    };
  }

  #violation(kind: string, detail: Record<string, unknown> = {}): void {
    const file = this.#io.env.MOCK_LOG;
    if (!file) return;
    mkdirSync(path.dirname(file), { recursive: true });
    appendFileSync(
      file,
      `${JSON.stringify({ at: new Date().toISOString(), kind, session_id: this.sessionId, ...detail })}\n`,
    );
  }

  #ms(n: number): number {
    return Math.round(n * this.#speed);
  }

  #sleep(n: number, signal?: AbortSignal): Promise<void> {
    const ms = this.#ms(n);
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new Interrupted());
      const t = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        reject(new Interrupted());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /* ---------------- rendering ---------------- */

  #render(): void {
    const lines: string[] = [];
    if (this.#busy)
      lines.push(`${sgr.orange('✻')} ${this.#spinner || 'Working…'} ${sgr.dim('(esc to interrupt)')}`, '');
    if (this.#dialog) {
      const d = this.#dialog;
      lines.push(...d.lines);
      d.options.forEach((o, i) => {
        lines.push(i === d.selected ? sgr.cyan(`❯ ${i + 1}. ${o}`) : `  ${i + 1}. ${o}`);
      });
      lines.push('', sgr.dim((d as Dialog & { footer?: string }).footer ?? 'Esc to cancel'));
    } else if (this.#sessionStarted) {
      lines.push(this.#screen.rule());
      const draft = this.#draft.split('\n');
      if (this.#draft === '') lines.push(`> ${sgr.dim('Try "write a test for interpolate.ts"')}`);
      else
        draft.forEach((l, i) => {
          lines.push(`${i === 0 ? '> ' : '  '}${l}`);
        });
      lines.push(this.#screen.rule());
      if (this.#draft.startsWith('/') && !this.#draft.includes(' ')) {
        for (const [cmd, desc] of SLASH.filter(([c]) => c.startsWith(this.#draft)))
          lines.push(`  ${sgr.cyan(cmd.padEnd(12))} ${sgr.dim(desc)}`);
      } else {
        const label = MODE_LABEL[this.#mode];
        lines.push(
          `  ${label ? `${sgr.yellow(label)} ${sgr.dim('(shift+tab to cycle)')}` : sgr.dim('? for shortcuts')}`,
        );
        if (this.#statusText) lines.push(`  ${this.#statusText}`);
      }
    }
    this.#screen.live(lines);
  }

  #print(...lines: string[]): void {
    this.#screen.print(...lines);
  }

  /* ---------------- input ---------------- */

  #onData(data: string): void {
    for (const ev of this.#keys.feed(data)) this.#onKey(ev);
    this.#render();
  }

  #onKey(ev: KeyEvent): void {
    if (ev.type === 'truncated') {
      this.#violation('keystrokes-truncated', { sent: ev.sent, kept: ev.kept });
      return;
    }
    if (ev.type === 'paste') {
      if (!this.#sessionStarted && !this.#dialog)
        this.#violation('paste-before-session-start', { text: ev.text });
      if (hasControl(ev.text)) this.#violation('control-chars-in-paste', { text: ev.text });
    }
    const d = this.#dialog;
    if (d) {
      this.#dialogKey(d, ev);
      return;
    }
    if (!this.#sessionStarted) return;
    switch (ev.type) {
      case 'char':
        this.#draft += ev.ch;
        return;
      case 'paste':
        // ARCHITECTURE §4.3 rule 6: the daemon types this one lead line before a long paste on
        // purpose (an empty box otherwise). Any other draft in front of a paste is a merge.
        if (this.#draft !== '' && this.#draft !== DAEMON_LONG_PASTE_LEAD) this.#draftMerged = true;
        this.#draft += ev.text;
        this.#draftPasted = true;
        return;
      case 'backspace':
        this.#draft = this.#draft.slice(0, -1);
        if (this.#draft === '') this.#draftPasted = this.#draftMerged = false;
        return;
      case 'backtab': {
        const cycle: ModeId[] = ['default', 'acceptEdits', 'plan'];
        const i = cycle.indexOf(this.#mode);
        this.#mode = cycle[(i + 1) % cycle.length] as ModeId;
        this.#refreshStatus();
        return;
      }
      case 'esc':
        if (this.#busy) this.#abort?.abort();
        return;
      case 'ctrl':
        if (ev.key === 's') {
          if (this.#draft) {
            this.#stash = this.#draft;
            this.#draft = '';
            this.#draftPasted = this.#draftMerged = false;
          }
        } else if (ev.key === 'c') {
          if (this.#busy) this.#abort?.abort();
          else if (this.#draft) this.#draft = '';
          else if (Date.now() - this.#ctrlCAt < 2000) void this.quit('prompt_input_exit');
          else {
            this.#ctrlCAt = Date.now();
            this.#print(sgr.dim('Press Ctrl-C again to exit'));
          }
        } else if (ev.key === 'd' && !this.#draft) void this.quit('prompt_input_exit');
        return;
      case 'enter': {
        const sub = { text: this.#draft, pasted: this.#draftPasted, merged: this.#draftMerged };
        this.#draft = '';
        this.#draftPasted = this.#draftMerged = false;
        if (sub.text.trim() === '') return;
        void this.#submit(sub);
        if (this.#stash !== null) {
          this.#draft = this.#stash;
          this.#stash = null;
        }
        return;
      }
      default:
        return;
    }
  }

  #dialogKey(d: Dialog, ev: KeyEvent): void {
    const choose = (i: number) => {
      if (d.pasteSeen && d.approving.includes(i))
        this.#violation('dialog-approved-by-stray-input', { dialog: d.kind, option: d.options[i] });
      this.#dialog = null;
      d.resolve(i);
    };
    switch (ev.type) {
      case 'paste':
        // The pasted prompt is lost; the dialog stays up with its selection.
        d.pasteSeen = true;
        this.#violation('paste-into-dialog', { dialog: d.kind, text: ev.text });
        return;
      case 'up':
        d.selected = Math.max(0, d.selected - 1);
        return;
      case 'down':
        d.selected = Math.min(d.options.length - 1, d.selected + 1);
        return;
      case 'enter':
        choose(d.selected);
        return;
      case 'esc':
        this.#dialog = null;
        d.resolve(-1);
        return;
      case 'ctrl':
        if (ev.key === 'c') {
          this.#dialog = null;
          d.resolve(-1);
        }
        return;
      case 'char': {
        const n = Number(ev.ch);
        if (n >= 1 && n <= d.options.length) choose(n - 1);
        return;
      }
      default:
        return;
    }
  }

  #ask(spec: Omit<Dialog, 'selected' | 'pasteSeen' | 'resolve'> & { footer?: string }): Promise<number> {
    return new Promise((resolve) => {
      this.#dialog = { ...spec, selected: 0, pasteSeen: false, resolve } as Dialog;
      this.#render();
    });
  }

  /* ---------------- submissions ---------------- */

  async #submit(sub: Submission, argv = false): Promise<void> {
    const text = sub.text;
    if (!argv && text.startsWith('!')) {
      if (sub.pasted) this.#violation('shell-from-paste', { command: text.slice(1).trim() });
      this.#print(
        `${sgr.orange('!')} ${text.slice(1).trim()}`,
        sgr.dim('  ⎿  (mock: shell command not run)'),
        '',
      );
      return;
    }
    if (!argv && text.startsWith('/')) {
      if (sub.pasted) this.#violation('slash-from-paste', { command: text.split(/\s/)[0] });
      await this.#slash(text);
      return;
    }
    if (sub.pasted && sub.merged) this.#violation('draft-merged-with-paste', { text });
    if (this.#busy) {
      this.#queue.push({ sub, origin: 'human' });
      return;
    }
    await this.#turnLoop({ sub, origin: 'human' });
  }

  async #slash(text: string): Promise<void> {
    const cmd = text.split(/\s/)[0];
    this.#print(sgr.dim(`> ${text}`));
    switch (cmd) {
      case '/clear':
        await this.#hooks.fire('SessionEnd', { ...this.#common(), reason: 'clear' });
        this.#screen.clear();
        await this.#hooks.fire(
          'SessionStart',
          { ...this.#common(), source: 'clear', model: MODEL.id },
          { target: 'clear' },
        );
        return;
      case '/compact':
        this.#print(sgr.dim('  ⎿  Compacted (mock)'), '');
        await this.#hooks.fire(
          'SessionStart',
          { ...this.#common(), source: 'compact', model: MODEL.id },
          { target: 'compact' },
        );
        return;
      case '/exit':
        await this.quit('prompt_input_exit');
        return;
      case '/login':
        this.#print('  ⎿  Login successful (mock)', '');
        return;
      case '/help':
        this.#print(...SLASH.map(([c, d]) => `  ${c.padEnd(12)} ${sgr.dim(d)}`), '');
        return;
      default:
        this.#print(sgr.dim(`  ⎿  ${cmd} (mock: nothing to do)`), '');
    }
  }

  #wake(text: string): void {
    // asyncRewake: hook output, not the user. Leaves the draft and keyboard alone.
    const sub = { text, pasted: false, merged: false };
    if (this.#busy) this.#queue.push({ sub, origin: 'task-notification' });
    else void this.#turnLoop({ sub, origin: 'task-notification' });
  }

  async #turnLoop(first: { sub: Submission; origin: 'human' | 'task-notification' }): Promise<void> {
    this.#busy = true;
    this.#idle = new Promise((r) => {
      this.#idleResolve = r;
    });
    let next: typeof first | undefined = first;
    while (next && !this.#exiting) {
      await this.#runTurn(next.sub.text, next.origin);
      next = this.#queue.shift();
    }
    this.#busy = false;
    this.#spinner = '';
    this.#render();
    this.#idleResolve?.();
  }

  /* ---------------- a turn ---------------- */

  async #runTurn(text: string, origin: 'human' | 'task-notification'): Promise<void> {
    const abort = new AbortController();
    this.#abort = abort;
    const promptId = randomUUID();
    if (origin === 'human') {
      const res = await this.#hooks.fire('UserPromptSubmit', {
        ...this.#common(),
        prompt: text,
        prompt_id: promptId,
      });
      const block = res.find((r) => r.blocked !== undefined || r.output?.decision === 'block');
      if (block) {
        const reason = block.blocked ?? String(block.output?.reason ?? '');
        this.#print(sgr.red(`  ⎿  UserPromptSubmit operation blocked by hook: ${reason}`), '');
        return;
      }
      this.#print(sgr.dim(`> ${text}`), '');
    } else {
      this.#print(`${sgr.cyan('⏺')} ${sgr.dim('Background task feedback:')}`, `  ${text}`, '');
    }
    this.#spinner = 'Thinking…';
    this.#render();
    try {
      await this.#sleep(400, abort.signal);
    } catch {
      // Esc before the reply starts: no Stop, nothing in the transcript, prompt back in the box.
      if (origin === 'human') this.#draft = text;
      return;
    }
    this.#transcript.user(text, origin === 'human' ? 'human' : 'task-notification', promptId);
    const { scenario } = pickScenario(text, this.#turn, this.#io.env);
    this.#turn++;
    let last = '';
    const held: Step[] = [];
    try {
      for (const step of scenario.steps) {
        // Once something is held, everything after it waits too: later text describes its results.
        if (this.#mode === 'plan' && (held.length > 0 || isMutating(step))) {
          held.push(step);
          continue;
        }
        const out = await this.#step(step, abort.signal);
        if (out) last = out;
      }
      if (held.length) {
        const go = await this.#planApproval(scenario.steps, abort.signal);
        if (go) for (const step of held) last = (await this.#step(step, abort.signal)) ?? last;
      }
    } catch (e) {
      if (e instanceof Interrupted) {
        this.#print(sgr.red('  ⎿  Interrupted by user'), '');
        return; // Stop does not run on user interrupt
      }
      if (e instanceof TurnFailed) {
        await this.#hooks.fire('StopFailure', { ...this.#common(), error: e.message });
        return;
      }
      throw e;
    } finally {
      this.#abort = null;
    }
    this.#usage.contextUsed += 1800;
    this.#usage.costUsd += 0.012;
    this.#refreshStatus();
    await this.#hooks.fire('Stop', {
      ...this.#common(),
      stop_hook_active: false,
      last_assistant_message: last,
      background_tasks: [],
    });
  }

  async #planApproval(steps: Step[], signal: AbortSignal): Promise<boolean> {
    const planStep = steps.find((s): s is Extract<Step, { type: 'plan' }> => s.type === 'plan');
    const plan = planStep
      ? planStep.entries.map((e, i) => `${i + 1}. ${e.content}`).join('\n')
      : 'Make the changes described above.';
    const input = { plan };
    const id = this.#toolId();
    this.#transcript.toolUse(id, 'ExitPlanMode', input, MODEL.id);
    await this.#hooks.fire(
      'PreToolUse',
      { ...this.#common(), tool_name: 'ExitPlanMode', tool_input: input, tool_use_id: id },
      { target: 'ExitPlanMode' },
    );
    const choice = await this.#permission(
      'ExitPlanMode',
      input,
      {
        kind: 'plan',
        lines: [
          sgr.bold('Ready to code?'),
          '',
          "Here is Claude's plan:",
          ...plan.split('\n').map((l) => `  ${l}`),
          '',
          'Would you like to proceed?',
          '',
        ],
        options: ['Yes, and auto-accept edits', 'Yes, and manually approve edits', 'No, keep planning'],
        approving: [0, 1],
      },
      signal,
      true,
    );
    const ok = choice === 'allow' || choice === 'always';
    if (ok) this.#mode = choice === 'always' ? 'acceptEdits' : 'default';
    this.#transcript.toolResult(id, ok ? 'User approved the plan' : 'User rejected the plan', { plan });
    await this.#hooks.fire(
      'PostToolUse',
      {
        ...this.#common(),
        tool_name: 'ExitPlanMode',
        tool_input: input,
        tool_use_id: id,
        tool_response: { plan, approved: ok },
        duration_ms: 0,
      },
      { target: 'ExitPlanMode' },
    );
    this.#refreshStatus();
    return ok;
  }

  #toolId(): string {
    return `toolu_mock_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }

  async #step(
    step: Step,
    signal: AbortSignal,
    agent?: { id: string; type: string; t: Transcript },
  ): Promise<string | undefined> {
    const indent = agent ? '    ' : '';
    switch (step.type) {
      case 'text': {
        this.#spinner = 'Writing…';
        this.#render();
        await this.#sleep(Math.min(1500, step.text.length * 12), signal);
        const [first, ...rest] = step.text.replace(/^\n+|\n+$/g, '').split('\n');
        this.#print(`${indent}${sgr.cyan('⏺')} ${first}`, ...rest.map((l) => `${indent}  ${l}`), '');
        (agent?.t ?? this.#transcript).assistantText(step.text, MODEL.id, {
          input_tokens: 1200,
          output_tokens: Math.ceil(step.text.length / 4),
        });
        return step.text;
      }
      case 'thought':
        this.#spinner = 'Thinking…';
        this.#render();
        await this.#sleep(900, signal);
        this.#print(`${indent}${sgr.dim('✻ Thought for 1s (ctrl+o to show thinking)')}`, '');
        return;
      case 'pause':
        await this.#sleep(step.ms, signal);
        return;
      case 'plan':
        this.#print(
          `${indent}${sgr.cyan('⏺')} ${sgr.bold('Update Todos')}`,
          ...step.entries.map((e) => `${indent}  ⎿  ${e.status === 'completed' ? '☒' : '☐'} ${e.content}`),
          '',
        );
        return;
      case 'usage': {
        const u = this.#usage;
        if (step.sessionPct !== undefined) u.sessionPct = step.sessionPct;
        if (step.weeklyPct !== undefined) u.weeklyPct = step.weeklyPct;
        if (step.resetsInMin !== undefined) u.sessionResetsAt = Date.now() + step.resetsInMin * 60_000;
        if (step.weeklyResetsInMin !== undefined)
          u.weeklyResetsAt = Date.now() + step.weeklyResetsInMin * 60_000;
        if (step.contextUsed !== undefined) u.contextUsed = step.contextUsed;
        if (step.costUsd !== undefined) u.costUsd = step.costUsd;
        this.#refreshStatus();
        return;
      }
      case 'read': {
        const outside = step.outsideRepo || path.isAbsolute(step.path) || step.path.startsWith('..');
        const file = path.isAbsolute(step.path) ? step.path : path.join(this.cwd, step.path);
        await this.#tool(
          'Read',
          { file_path: file },
          step.path,
          { kind: 'read', outsideRepo: outside },
          signal,
          agent,
          async () => {
            if (outside) return { ok: true, text: `(outside the checkout: ${step.path})` };
            const t = readText(this.cwd, step.path);
            if (t === null) return { ok: false, text: `File does not exist.` };
            return { ok: true, text: `Read ${t.split('\n').length} lines` };
          },
        );
        return;
      }
      case 'search':
        await this.#tool(
          'Grep',
          { pattern: step.query, path: this.cwd },
          `pattern: "${step.query}"`,
          { kind: 'search' },
          signal,
          agent,
          async () => ({
            ok: true,
            text: step.result ?? 'Found 3 files',
          }),
        );
        return;
      case 'edit': {
        const exists = existsSync(path.join(this.cwd, step.path));
        const name = step.content !== undefined || !exists ? 'Write' : 'Edit';
        const input =
          name === 'Write'
            ? { file_path: path.join(this.cwd, step.path), content: step.content ?? step.replace ?? '' }
            : {
                file_path: path.join(this.cwd, step.path),
                old_string: step.find ?? '',
                new_string: step.replace ?? '',
              };
        await this.#tool(
          name,
          input,
          step.path,
          { kind: 'edit', outsideRepo: path.isAbsolute(step.path) || step.path.startsWith('..') },
          signal,
          agent,
          async () => {
            try {
              const r = applyEdit(this.cwd, step.path, step);
              this.#linesAdded += r.additions;
              this.#linesRemoved += r.deletions;
              return {
                ok: true,
                text: `Updated ${step.path} with ${r.additions} addition${r.additions === 1 ? '' : 's'} and ${r.deletions} removal${r.deletions === 1 ? '' : 's'}`,
                structured: { filePath: r.abs, additions: r.additions, deletions: r.deletions },
              };
            } catch (e) {
              if (e instanceof OutsideCwdError)
                return { ok: false, text: `Refused: ${step.path} is outside the checkout.` };
              throw e;
            }
          },
        );
        return;
      }
      case 'delete':
        await this.#tool(
          'Bash',
          { command: `rm ${step.path}`, description: `Delete ${step.path}` },
          `rm ${step.path}`,
          { kind: 'delete' },
          signal,
          agent,
          async () => {
            const r = deleteFile(this.cwd, step.path);
            return {
              ok: r.oldText !== null,
              text: r.oldText === null ? `rm: ${step.path}: No such file` : '(No content)',
            };
          },
        );
        return;
      case 'execute': {
        const action: Action = { kind: 'execute', command: step.command };
        if (step.network !== undefined) action.network = step.network;
        if (step.outsideRepo !== undefined) action.outsideRepo = step.outsideRepo;
        await this.#tool(
          'Bash',
          { command: step.command, description: `Run ${step.command}` },
          step.command,
          action,
          signal,
          agent,
          async () => {
            this.#spinner = `Running ${step.command}…`;
            this.#render();
            await this.#sleep(step.durationMs ?? 600, signal);
            const out = (step.output ?? []).filter((l) => l !== '');
            const shown = out.slice(-5);
            const more = out.length - shown.length;
            const text = [...shown, ...(more > 0 ? [`… +${more} lines`] : [])].join('\n') || '(No content)';
            const code = step.exitCode ?? 0;
            return {
              ok: code === 0,
              text: code === 0 ? text : `Error: Exit code ${code}\n${text}`,
              structured: { stdout: out.join('\n'), exitCode: code },
            };
          },
        );
        return;
      }
      case 'fetch':
        await this.#tool(
          'WebFetch',
          { url: step.url, prompt: 'Summarise the page' },
          step.url,
          { kind: 'fetch', network: true },
          signal,
          agent,
          async () => ({
            ok: true,
            text: step.result ?? `Received ${step.url}`,
          }),
        );
        return;
      case 'question':
        return this.#question(step, signal, agent);
      case 'subagent':
        return this.#subagent(step, signal);
      case 'hub':
        await this.#hub(step, signal, agent);
        return;
      case 'fail':
        return this.#fail(step, signal);
    }
  }

  /** One Claude tool call: PreToolUse → (permission) → run → PostToolUse, with transcript records. */
  async #tool(
    name: string,
    input: Record<string, unknown>,
    label: string,
    action: Action,
    signal: AbortSignal,
    agent: { id: string; type: string; t: Transcript } | undefined,
    body: () => Promise<{ ok: boolean; text: string; structured?: unknown }>,
  ): Promise<{ ok: boolean; text: string; structured?: unknown } | null> {
    const indent = agent ? '    ' : '';
    const id = this.#toolId();
    const t = agent?.t ?? this.#transcript;
    const who = agent ? { agent_id: agent.id, agent_type: agent.type } : {};
    t.toolUse(id, name, input, MODEL.id);
    const display = `${sgr.bold(name)}(${label})`;
    const pre = await this.#hooks.fire(
      'PreToolUse',
      { ...this.#common(), ...who, tool_name: name, tool_input: input, tool_use_id: id },
      { target: name },
    );
    const decision = pre
      .map(
        (r) =>
          r.output?.hookSpecificOutput as
            | { permissionDecision?: string; permissionDecisionReason?: string }
            | undefined,
      )
      .find((o) => o?.permissionDecision);
    let source: 'config' | 'hook' | 'user' = 'config';
    let allowed: boolean;
    if (decision?.permissionDecision === 'deny') allowed = false;
    else if (decision?.permissionDecision === 'allow') allowed = true;
    else {
      const key = `${name}:${action.kind === 'execute' ? (action.command ?? '').split(/\s/)[0] : ''}`;
      const auto =
        decision?.permissionDecision !== 'ask' &&
        (this.#mode === 'bypassPermissions' ||
          this.persona.autoAllows(this.#semantic(), action) ||
          allowedBySettings(
            this.#settings,
            name,
            typeof input.command === 'string' ? input.command : undefined,
          ) ||
          this.#remembered.has(key));
      if (auto) allowed = true;
      else {
        const answer = await this.#permission(
          name,
          input,
          this.#permissionDialog(name, input, action),
          signal,
          false,
          agent,
        );
        if (answer === 'always') this.#remembered.add(key);
        if (answer === 'abort') {
          t.toolResult(id, "The user doesn't want to proceed with this tool use.", null, {
            decision: 'reject',
            source: 'user',
          });
          this.#print(`${indent}${sgr.red('⏺')} ${display}`, `${indent}  ⎿  ${sgr.red('User rejected')}`, '');
          throw new Interrupted();
        }
        source = answer === 'hook-allow' || answer === 'hook-deny' ? 'hook' : 'user';
        allowed = answer === 'allow' || answer === 'always' || answer === 'hook-allow';
      }
    }
    if (!allowed) {
      const why = decision?.permissionDecisionReason ?? 'Denied by hook';
      t.toolResult(id, why, null, { decision: 'reject', source: 'hook' });
      this.#print(`${indent}${sgr.red('⏺')} ${display}`, `${indent}  ⎿  ${sgr.red(why)}`, '');
      await this.#hooks.fire(
        'PostToolUseFailure',
        {
          ...this.#common(),
          ...who,
          tool_name: name,
          tool_input: input,
          tool_use_id: id,
          error: why,
          is_interrupt: false,
        },
        { target: name },
      );
      return null;
    }
    const started = Date.now();
    this.#spinner = `${name}…`;
    this.#render();
    const res = await body();
    const lines = res.text.split('\n');
    this.#print(
      `${indent}${res.ok ? sgr.green('⏺') : sgr.red('⏺')} ${display}`,
      ...lines.map((l, i) => `${indent}  ${i === 0 ? '⎿  ' : '   '}${res.ok ? l : sgr.red(l)}`),
      '',
    );
    t.toolResult(id, res.text, res.structured ?? null, { decision: 'accept', source });
    const event = res.ok ? 'PostToolUse' : 'PostToolUseFailure';
    await this.#hooks.fire(
      event,
      {
        ...this.#common(),
        ...who,
        tool_name: name,
        tool_input: input,
        tool_use_id: id,
        ...(res.ok
          ? { tool_response: res.structured ?? { output: res.text } }
          : { error: res.text, is_interrupt: false }),
        duration_ms: Date.now() - started,
      },
      { target: name },
    );
    return res;
  }

  #semantic() {
    return this.persona.modes.find((m) => m.id === this.#mode)?.semantic ?? 'ask';
  }

  #permissionDialog(
    name: string,
    input: Record<string, unknown>,
    action: Action,
  ): Omit<Dialog, 'selected' | 'pasteSeen' | 'resolve'> {
    const no = 'No, and tell Claude what to do differently (esc)';
    if (name === 'Bash') {
      const cmd = String(input.command);
      return {
        kind: 'permission',
        lines: [
          sgr.bold('Bash command'),
          '',
          `  ${cmd}`,
          sgr.dim(`  ${String(input.description ?? '')}`),
          '',
          'Do you want to proceed?',
        ],
        options: ['Yes', `Yes, and don't ask again for ${cmd.split(/\s/)[0]} commands in ${this.cwd}`, no],
        approving: [0, 1],
      };
    }
    if (name === 'Edit' || name === 'Write') {
      const file = path.relative(this.cwd, String(input.file_path));
      const preview = String(input.new_string ?? input.content ?? '')
        .split('\n')
        .slice(0, 6);
      return {
        kind: 'permission',
        lines: [
          sgr.bold(name === 'Write' ? 'Create file' : 'Edit file'),
          `  ${file}`,
          ...preview.map((l) => sgr.green(`  + ${l}`)),
          '',
          `Do you want to ${name === 'Write' ? 'create' : 'make this edit to'} ${path.basename(file)}?`,
        ],
        options: ['Yes', 'Yes, allow all edits during this session (shift+tab)', no],
        approving: [0, 1],
      };
    }
    if (name === 'WebFetch') {
      return {
        kind: 'permission',
        lines: [
          sgr.bold('Fetch'),
          '',
          `  ${String(input.url)}`,
          '',
          'Do you want to allow Claude to fetch this content?',
        ],
        options: ['Yes', `Yes, and don't ask again for ${new URL(String(input.url)).host}`, no],
        approving: [0, 1],
      };
    }
    return {
      kind: 'permission',
      lines: [
        sgr.bold('Tool use'),
        '',
        `  ${name}(${JSON.stringify(input).slice(0, 200)})${action.kind === 'mcp' ? ' (MCP)' : ''}`,
        '',
        'Do you want to proceed?',
      ],
      options: ['Yes', `Yes, and don't ask again for ${name} commands in ${this.cwd}`, no],
      approving: [0, 1],
    };
  }

  /**
   * The terminal dialog and the PermissionRequest hook race; the first answer wins. A terminal
   * No/Esc cancels the hook request; a terminal Yes leaves it running and ignores its late answer.
   */
  async #permission(
    name: string,
    input: Record<string, unknown>,
    dialog: Omit<Dialog, 'selected' | 'pasteSeen' | 'resolve'>,
    signal: AbortSignal,
    plan = false,
    agent?: { id: string; type: string },
  ): Promise<'allow' | 'always' | 'deny' | 'abort' | 'hook-allow' | 'hook-deny'> {
    const hookAbort = new AbortController();
    const who = agent ? { agent_id: agent.id, agent_type: agent.type } : {};
    const isMcp = name.startsWith('mcp__');
    const hook = this.#hooks
      .fire(
        'PermissionRequest',
        {
          ...this.#common(),
          ...who,
          tool_name: name,
          tool_input: input,
          permission_suggestions: [
            { type: 'addRules', rules: [{ toolName: name }], behavior: 'allow', destination: 'session' },
          ],
          ...(isMcp ? { mcp_server: { name: name.split('__')[1], source: 'dynamic' } } : {}),
        },
        { target: name, signal: hookAbort.signal },
      )
      .then((rs) => {
        for (const r of rs) {
          const d = (
            r.output?.hookSpecificOutput as { decision?: { behavior?: string; message?: string } } | undefined
          )?.decision;
          if (d?.behavior === 'allow') return 'hook-allow' as const;
          if (d?.behavior === 'deny') return 'hook-deny' as const;
        }
        return null;
      });
    const notify = setTimeout(
      () =>
        void this.#hooks.fire(
          'Notification',
          {
            ...this.#common(),
            message: `Claude needs your permission to use ${name}`,
            notification_type: 'permission_prompt',
          },
          { target: 'permission_prompt' },
        ),
      this.#ms(6000),
    );
    let dialogDone = false;
    const terminal = this.#ask(dialog).then((choice) => {
      dialogDone = true;
      return choice;
    });
    const onAbort = () => {
      if (this.#dialog) {
        const d = this.#dialog;
        this.#dialog = null;
        d.resolve(-1);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const winner = await Promise.race([
        terminal.then((c) => ({ from: 'terminal' as const, c })),
        hook.then((h) => (h ? { from: 'hook' as const, h } : new Promise<never>(() => {}))),
      ]);
      if (winner.from === 'hook') {
        if (!dialogDone && this.#dialog) this.#dialog = null;
        this.#print(
          sgr.dim(`  ⎿  ${winner.h === 'hook-allow' ? 'Allowed' : 'Denied'} by PermissionRequest hook`),
        );
        if (plan) return winner.h === 'hook-allow' ? 'always' : 'deny';
        return winner.h;
      }
      if (signal.aborted) throw new Interrupted();
      const c = winner.c;
      if (c === 0) return plan ? 'always' : 'allow';
      if (c === 1) return plan ? 'allow' : 'always';
      hookAbort.abort();
      if (plan) return 'deny';
      return 'abort';
    } finally {
      clearTimeout(notify);
      signal.removeEventListener('abort', onAbort);
      this.#render();
    }
  }

  async #question(
    step: Extract<Step, { type: 'question' }>,
    signal: AbortSignal,
    agent?: { id: string; type: string; t: Transcript },
  ) {
    const input = {
      questions: [{ question: step.question, options: step.options.map((label) => ({ label })) }],
    };
    const id = this.#toolId();
    (agent?.t ?? this.#transcript).toolUse(id, 'AskUserQuestion', input, MODEL.id);
    await this.#hooks.fire(
      'PreToolUse',
      { ...this.#common(), tool_name: 'AskUserQuestion', tool_input: input, tool_use_id: id },
      { target: 'AskUserQuestion' },
    );
    const onAbort = () => {
      if (this.#dialog) {
        const d = this.#dialog;
        this.#dialog = null;
        d.resolve(-1);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const choice = await this.#ask({
      kind: 'question',
      lines: [sgr.bold(step.question), ''],
      options: [...step.options, 'Type something.'],
      approving: step.options.map((_, i) => i),
    });
    signal.removeEventListener('abort', onAbort);
    if (choice < 0) throw new Interrupted();
    const answer = step.options[choice] ?? '(typed answer)';
    this.#print(
      `${sgr.cyan('⏺')} ${sgr.bold('User answered Claude’s questions:')}`,
      `  ⎿  · ${step.question} → ${answer}`,
      '',
    );
    (agent?.t ?? this.#transcript).toolResult(id, answer, { answers: { [step.question]: answer } });
    await this.#hooks.fire(
      'PostToolUse',
      {
        ...this.#common(),
        tool_name: 'AskUserQuestion',
        tool_input: input,
        tool_use_id: id,
        tool_response: { answers: { [step.question]: answer } },
        duration_ms: 0,
      },
      { target: 'AskUserQuestion' },
    );
    return answer;
  }

  async #subagent(step: Extract<Step, { type: 'subagent' }>, signal: AbortSignal): Promise<string> {
    const agentId = randomUUID().slice(0, 8);
    const agentType = 'general-purpose';
    const input = {
      description: step.title,
      prompt: step.description ?? step.title,
      subagent_type: agentType,
    };
    const id = this.#toolId();
    this.#transcript.toolUse(id, 'Agent', input, MODEL.id);
    await this.#hooks.fire(
      'PreToolUse',
      { ...this.#common(), tool_name: 'Agent', tool_input: input, tool_use_id: id },
      { target: 'Agent' },
    );
    this.#print(`${sgr.cyan('⏺')} ${sgr.bold('Agent')}(${step.title})`);
    const sub = this.#transcript.subagent(agentId, {
      agentType,
      description: step.title,
      toolUseId: id,
      spawnDepth: 1,
      finished: false,
    });
    await this.#hooks.fire(
      'SubagentStart',
      { ...this.#common(), agent_id: agentId, agent_type: agentType },
      { target: agentType },
    );
    const agent = { id: agentId, type: agentType, t: sub };
    let last = step.result ?? '';
    for (const s of step.steps) last = (await this.#step(s, signal, agent)) ?? last;
    const result = step.result ?? last;
    this.#print(`  ⎿  ${sgr.dim('Done')} ${result.split('\n')[0] ?? ''}`, '');
    await this.#hooks.fire(
      'SubagentStop',
      {
        ...this.#common(),
        agent_id: agentId,
        agent_type: agentType,
        agent_transcript_path: sub.path,
        last_assistant_message: result,
        stop_hook_active: false,
        background_tasks: [],
      },
      { target: agentType },
    );
    this.#transcript.toolResult(id, result, {
      status: 'completed',
      content: [{ type: 'text', text: result }],
    });
    await this.#hooks.fire(
      'PostToolUse',
      {
        ...this.#common(),
        tool_name: 'Agent',
        tool_input: input,
        tool_use_id: id,
        tool_response: { status: 'completed', content: [{ type: 'text', text: result }] },
        duration_ms: 0,
      },
      { target: 'Agent' },
    );
    return result;
  }

  #mcpClient(): { name: string; client: McpClient } | null {
    const spec = this.#mcp.find((s) => /hub/.test(s.name)) ?? this.#mcp[0];
    if (!spec) return null;
    let c = this.#mcpClients.get(spec.name);
    if (!c) {
      c = new McpClient(spec, this.cwd, { name: 'claude-code', version: MOCK_CLAUDE_VERSION });
      this.#mcpClients.set(spec.name, c);
    }
    return { name: spec.name, client: c };
  }

  async #hub(
    step: Extract<Step, { type: 'hub' }>,
    signal: AbortSignal,
    agent?: { id: string; type: string; t: Transcript },
  ): Promise<void> {
    const conn = this.#mcpClient();
    if (!conn) {
      await this.#tool(
        `mcp__hub__${step.tool}`,
        step.args,
        step.title ?? step.tool,
        { kind: 'mcp', tool: step.tool },
        signal,
        agent,
        async () => ({
          ok: false,
          text: step.offline ?? 'Error: No such tool available: the hub MCP server is not connected.',
        }),
      );
      return;
    }
    let tool = step.tool;
    let args = fillArgs(step.args, this.#hubSaved) as Record<string, unknown>;
    let last: McpCallResult | undefined;
    for (let round = 0; round < 40; round++) {
      let result: McpCallResult | undefined;
      const res = await this.#tool(
        `mcp__${conn.name}__${tool}`,
        args,
        `${conn.name} - ${tool}`,
        { kind: 'mcp', tool },
        signal,
        agent,
        async () => {
          const call = conn.client.call(tool, args);
          result = await Promise.race([
            call,
            new Promise<never>((_, reject) =>
              signal.addEventListener('abort', () => reject(new Interrupted()), { once: true }),
            ),
          ]);
          return {
            ok: !result.isError,
            text: result.text || JSON.stringify(result.data),
            structured: result.data,
          };
        },
      );
      if (!result) break;
      last = result;
      if (!res?.ok || !step.follow) break;
      const d = (result.data ?? {}) as { status?: string; request_id?: string; timed_out?: boolean };
      if ((d.status === 'pending' || d.status === 'queued') && d.request_id) {
        tool = 'wait';
        args = { request_id: d.request_id };
        continue;
      }
      if (tool === 'wait' && 'session_id' in args && d.timed_out) continue;
      break;
    }
    if (step.save && last?.data !== undefined) {
      const d = last.data as { sessions?: { you?: boolean }[] };
      this.#hubSaved[step.save] = Array.isArray(d?.sessions)
        ? { ...d, others: d.sessions.filter((s) => !s.you) }
        : last.data;
    }
    const branch = hubBranch(step, last);
    if (branch) for (const s of branch) await this.#step(s, signal, agent);
  }

  async #fail(step: Extract<Step, { type: 'fail' }>, signal: AbortSignal): Promise<undefined> {
    switch (step.kind) {
      case 'crash':
        this.#io.stderr.write(`${step.message ?? 'Error: worker exited unexpectedly'}\n`);
        this.#io.stdout.write('\x1b[?2004l');
        this.#io.exit(1);
        await new Promise(() => {});
        return;
      case 'auth':
        // `once`: after /login the same prompt goes through.
        if (step.once && this.#authFailed) return;
        this.#authFailed = true;
        this.#print(
          sgr.red(step.message ?? 'API Error: 401 · OAuth token has expired. Please run /login'),
          '',
        );
        throw new TurnFailed('authentication_failed');
      case 'rate': {
        const sec = step.retryAfterSec ?? 20;
        this.#print(
          sgr.yellow(`  ⎿  API Error (429 Too Many Requests) · Retrying in ${sec} seconds… (attempt 1/10)`),
        );
        await this.#sleep(sec * 1000, signal);
        return;
      }
      case 'usage-limit': {
        const at = Date.now() + (step.resetsInMin ?? 95) * 60_000;
        this.#usage.sessionPct = 100;
        this.#usage.sessionResetsAt = at;
        this.#refreshStatus();
        const clock = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        this.#print(
          sgr.red(step.message ?? `Claude usage limit reached. Your limit will reset at ${clock}.`),
          '',
        );
        throw new TurnFailed('rate_limit');
      }
      case 'quota':
        this.#print(sgr.red(step.message ?? 'Credit balance is too low'), '');
        throw new TurnFailed('billing_error');
    }
  }

  /* ---------------- status line ---------------- */

  statusJson(): Record<string, unknown> {
    const u = this.#usage;
    const size = CONTEXT_SIZE['context-spend'] ?? 200_000;
    const json: Record<string, unknown> = {
      hook_event_name: 'Status',
      session_id: this.sessionId,
      transcript_path: this.#transcript.path,
      cwd: this.cwd,
      model: MODEL,
      workspace: { current_dir: this.cwd, project_dir: this.cwd },
      version: MOCK_CLAUDE_VERSION,
      output_style: { name: 'default' },
      cost: {
        total_cost_usd: Math.round(u.costUsd * 10_000) / 10_000,
        total_duration_ms: Date.now() - this.#startedAt,
        total_api_duration_ms: this.#turn * 2400,
        total_lines_added: this.#linesAdded,
        total_lines_removed: this.#linesRemoved,
      },
      exceeds_200k_tokens: u.contextUsed > 200_000,
      context_window: {
        total_input_tokens: u.contextUsed,
        total_output_tokens: Math.round(u.contextUsed / 12),
        context_window_size: size,
        used_percentage: Math.round((u.contextUsed / size) * 100),
        current_usage: {
          input_tokens: 1200,
          output_tokens: 350,
          cache_creation_input_tokens: 800,
          cache_read_input_tokens: Math.max(0, u.contextUsed - 2000),
        },
      },
      prompt_cache: {
        caching_observed: true,
        warm: true,
        ttl: 300,
        expires_at: Math.round(Date.now() / 1000) + 300,
      },
    };
    if (!this.#apiKey) {
      json.rate_limits = {
        five_hour: { used_percentage: u.sessionPct, resets_at: Math.round(u.sessionResetsAt / 1000) },
        seven_day: { used_percentage: u.weeklyPct, resets_at: Math.round(u.weeklyResetsAt / 1000) },
      };
    }
    return json;
  }

  #refreshStatus(): void {
    if (!this.#settings?.statusLine?.command || !this.#hooks.trusted) {
      this.#render();
      return;
    }
    if (this.#statusTimer) clearTimeout(this.#statusTimer);
    this.#statusTimer = setTimeout(() => {
      this.#statusTimer = null;
      void runStatusLine(this.#settings, this.statusJson(), this.cwd, this.#io.env).then((line) => {
        if (line !== null) this.#statusText = line;
        this.#render();
      });
    }, this.#ms(300));
  }
}

class TurnFailed extends Error {}
