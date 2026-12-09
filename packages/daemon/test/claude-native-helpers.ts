import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BackendSink } from '../src/modules/agents/backend.ts';
import type { Pty, PtySpawnOptions } from '../src/modules/terminal/pty.ts';

/** PTY byte captures from the real `claude` 2.1.318 TUI (throwaway config, fake model server). */
export function recorded(name: string): string {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/claude-native/2.1.318');
  return readFileSync(path.join(dir, `${name}.raw`), 'utf8');
}

const RULE = '─'.repeat(60);

/** A screen in Claude Code 2.x style: header, input box between two rules, footer; or a dialog. */
export function tui(
  o: { input?: string; placeholder?: boolean; dialog?: string[]; above?: string[] } = {},
): string {
  const rows: string[] = [' Claude Code (fake screen for tests)', '', ...(o.above ?? []), ''];
  if (o.dialog) rows.push(RULE, ...o.dialog);
  else {
    const ph = o.placeholder === false ? '' : '\x1b[2mTry "fix the failing test"\x1b[22m';
    rows.push(RULE, `❯ ${o.input ? o.input : ph}`, RULE, '  ? for shortcuts');
  }
  return `\x1b[2J\x1b[H${rows.join('\r\n')}`;
}

export const PERMISSION_DIALOG = [
  ' Bash command',
  '   npm test -- stations',
  ' Do you want to proceed?',
  ' ❯ 1. Yes',
  "   2. Yes, and don't ask again for npm test commands",
  '   3. No, and tell Claude what to do differently (esc)',
];

export class FakePty implements Pty {
  readonly pid = 4242;
  readonly written: string[] = [];
  killed = false;
  spawned: PtySpawnOptions | null = null;
  onWrite: ((d: string) => void) | null = null;
  readonly #data: ((d: string) => void)[] = [];
  readonly #exit: ((e: { exitCode: number | null }) => void)[] = [];

  onData(fn: (d: string) => void): void {
    this.#data.push(fn);
  }
  onExit(fn: (e: { exitCode: number | null }) => void): void {
    this.#exit.push(fn);
  }
  write(d: string): void {
    this.written.push(d);
    this.onWrite?.(d);
  }
  resize(): void {}
  kill(): void {
    this.killed = true;
  }
  /** Claude prints something. */
  emit(d: string): void {
    for (const fn of this.#data) fn(d);
  }
  exit(code: number | null): void {
    for (const fn of this.#exit) fn({ exitCode: code });
  }
}

export interface SinkLog {
  states: [string, string | undefined][];
  items: { op: string; item: Record<string, unknown> }[];
  tools: Record<string, unknown>[];
  permissions: Record<string, unknown>[];
  gone: [string, string][];
  children: string[];
  exited: (number | null)[];
  info: Record<string, unknown>[];
}

export function recordingSink(): { sink: BackendSink; log: SinkLog } {
  const log: SinkLog = {
    states: [],
    items: [],
    tools: [],
    permissions: [],
    gone: [],
    children: [],
    exited: [],
    info: [],
  };
  const make = (prefix: string): BackendSink => ({
    state: (s, l) => log.states.push([`${prefix}${s}`, l]),
    item: (op, item) => log.items.push({ op, item: { ...item, sink: prefix } as Record<string, unknown> }),
    toolCall: (c) => log.tools.push({ ...c } as unknown as Record<string, unknown>),
    permission: (p) => log.permissions.push(p as unknown as Record<string, unknown>),
    permissionGone: (id, outcome) => log.gone.push([id, outcome]),
    subSession: (ext) => {
      log.children.push(ext);
      return `child-${ext}`;
    },
    childSink: (id) => make(`${id}:`),
    info: (patch) => log.info.push(patch),
    externalId: () => {},
    usage: () => {},
    exited: (code) => log.exited.push(code),
  });
  return { sink: make(''), log };
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

export async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting for condition');
    await tick(10);
  }
}

export function tempDirSync(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'aieditor-native-'));
}
