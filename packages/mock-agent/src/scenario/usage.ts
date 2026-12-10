/**
 * Usage state both transports keep per session (ARCHITECTURE §6): context, spend and the two rate
 * windows. How it is reported is transport-specific (ACP `usage_update`, the TUI's status line JSON).
 */
import type { Step } from '../scenarios.ts';

export interface UsageState {
  contextUsed: number;
  costUsd: number;
  sessionPct: number;
  weeklyPct: number;
  /** Epoch ms */
  sessionResetsAt: number;
  weeklyResetsAt: number;
}

export const CONTEXT_SIZE: Record<string, number> = {
  'context-spend': 200_000,
  'rate-windows': 272_000,
  tokens: 1_048_576,
};

export function initialUsage(now = Date.now()): UsageState {
  return {
    contextUsed: 12_000,
    costUsd: 0,
    sessionPct: 41,
    weeklyPct: 31,
    sessionResetsAt: now + 3 * 3600_000,
    weeklyResetsAt: now + 4 * 24 * 3600_000,
  };
}

/** A scenario `usage` step: set the fields it names, leave the rest. */
export function applyUsageStep(
  u: UsageState,
  step: Extract<Step, { type: 'usage' }>,
  now = Date.now(),
): void {
  if (step.sessionPct !== undefined) u.sessionPct = step.sessionPct;
  if (step.weeklyPct !== undefined) u.weeklyPct = step.weeklyPct;
  if (step.resetsInMin !== undefined) u.sessionResetsAt = now + step.resetsInMin * 60_000;
  if (step.weeklyResetsInMin !== undefined) u.weeklyResetsAt = now + step.weeklyResetsInMin * 60_000;
  if (step.contextUsed !== undefined) u.contextUsed = step.contextUsed;
  if (step.costUsd !== undefined) u.costUsd = step.costUsd;
}
