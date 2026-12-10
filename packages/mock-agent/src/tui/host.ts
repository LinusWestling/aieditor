/**
 * What the TUI's turn pieces (tool calls in `toolCall.ts`, scenario steps in `steps.ts`) need from
 * the session that owns the screen, dialogs, mode, hooks and transcript (`claude-tui.ts`).
 */
import { randomUUID } from 'node:crypto';
import type { Readable, Writable } from 'node:stream';
import type { Persona } from '../personas.ts';
import type { UsageState } from '../scenario/usage.ts';
import type { DialogSpec } from './dialog.ts';
import type { HookRunner, Settings } from './hooks.ts';
import type { Transcript } from './transcript.ts';

export interface TuiIo {
  stdin: Readable & { isTTY?: boolean; setRawMode?: (on: boolean) => void };
  stdout: Writable;
  stderr: Writable;
  env: NodeJS.ProcessEnv;
  cwd: string;
  exit(code: number): void;
}

export const MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions', 'auto'] as const;
export type ModeId = (typeof MODES)[number];

export const MODEL = { id: 'claude-opus-5-5', display_name: 'Opus 5.5' };

/** Esc / Ctrl-C / a rejected permission: the turn stops, Stop does not run. */
export class Interrupted extends Error {}

/** An API failure ends the turn with StopFailure. */
export class TurnFailed extends Error {}

/** The sub-agent a step runs inside, if any. */
export interface SubagentCtx {
  id: string;
  type: string;
  t: Transcript;
}

export function toolUseId(): string {
  return `toolu_mock_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export interface TuiHost {
  readonly io: TuiIo;
  readonly cwd: string;
  readonly persona: Persona;
  readonly settings: Settings | null;
  readonly hooks: HookRunner;
  readonly transcript: Transcript;
  readonly usage: UsageState;
  mode: ModeId;
  /** Fields every hook payload carries. */
  common(): Record<string, unknown>;
  /** Scaled by MOCK_SPEED. */
  ms(n: number): number;
  sleep(n: number, signal?: AbortSignal): Promise<void>;
  print(...lines: string[]): void;
  /** Set the spinner label and redraw. */
  spin(label: string): void;
  render(): void;
  refreshStatus(): void;
  /** Open a dialog; resolves with the chosen option, -1 when cancelled. */
  ask(spec: DialogSpec): Promise<number>;
  /** Close the open dialog as cancelled (-1). */
  cancelDialog(): void;
  /** Close the open dialog without answering it (another source answered). */
  dropDialog(): void;
}
