/** What a turn's pieces share: where updates go, what the agent provides, and cancellation. */
import type { ModeSemantic, Persona } from '../personas.ts';
import type { Step } from '../scenarios.ts';
import type { Turn } from './runner.ts';
import type { SessionRecord } from './session.ts';

export type Update = Record<string, unknown>;

export interface RunnerHost {
  persona: Persona;
  speed: number;
  clientSubagents: boolean;
  send(sessionId: string, update: Update): void;
  request<T>(method: string, params: unknown): Promise<T>;
  semantic(rec: SessionRecord): ModeSemantic;
  setMode(rec: SessionRecord, modeId: string): void;
  nextId(prefix: string): string;
  registerChild(parent: SessionRecord, child: SessionRecord, cancel: () => void): void;
  unregisterChild(parent: SessionRecord, childId: string): void;
  /** Drop-2 extension point: hub calls, failures. Returns false when it did not handle the step. */
  extra?(turn: Turn, step: Step, target: Target): Promise<boolean>;
}

/** Where updates go: the root session, a nested child, or the parent stream with a marker. */
export interface Target {
  sessionId: string;
  rec: SessionRecord;
  meta?: Record<string, unknown>;
  /** Flat sub-agent: apply effects but send nothing (Gemini/Kimi hide the child). */
  silent?: boolean;
}

export class Cancelled extends Error {}

export const textBlock = (text: string) => ({ type: 'content', content: { type: 'text', text } });
