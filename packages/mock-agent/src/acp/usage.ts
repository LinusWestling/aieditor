/**
 * Usage reports per persona channel (ARCHITECTURE §6). ACP v1 `usage_update` carries context
 * (`used`/`size`) and optional `cost`; Codex-style rate windows have no stable ACP field yet
 * (`quota/status` is Draft), so they travel in `_meta.codex.rateLimits`, shaped like the Codex
 * app-server's rate-limit notification. Kimi and Antigravity report nothing (UI: n/a).
 */
import type { Persona } from '../personas.ts';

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

/** The session/update payload for this persona, or null when it reports nothing. */
export function usageUpdate(p: Persona, u: UsageState): Record<string, unknown> | null {
  const size = CONTEXT_SIZE[p.usage];
  switch (p.usage) {
    case 'none':
      return null;
    case 'tokens':
      return { sessionUpdate: 'usage_update', used: u.contextUsed, size };
    case 'context-spend':
      return {
        sessionUpdate: 'usage_update',
        used: u.contextUsed,
        size,
        cost: { amount: Math.round(u.costUsd * 10_000) / 10_000, currency: 'USD' },
      };
    case 'rate-windows':
      return {
        sessionUpdate: 'usage_update',
        used: u.contextUsed,
        size,
        _meta: {
          codex: {
            rateLimits: {
              primary: {
                usedPercent: u.sessionPct,
                windowMinutes: 300,
                resetsAt: new Date(u.sessionResetsAt).toISOString(),
              },
              secondary: {
                usedPercent: u.weeklyPct,
                windowMinutes: 10_080,
                resetsAt: new Date(u.weeklyResetsAt).toISOString(),
              },
              planType: 'plus',
            },
          },
        },
      };
  }
}
