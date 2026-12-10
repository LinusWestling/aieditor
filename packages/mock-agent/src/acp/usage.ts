/**
 * Usage reports per persona channel (ARCHITECTURE §6). ACP v1 `usage_update` carries context
 * (`used`/`size`) and optional `cost`; Codex-style rate windows have no stable ACP field yet
 * (`quota/status` is Draft), so they travel in `_meta.codex.rateLimits`, shaped like the Codex
 * app-server's rate-limit notification. Kimi and Antigravity report nothing (UI: n/a).
 */
import type { Persona } from '../personas.ts';
import { CONTEXT_SIZE, type UsageState } from '../scenario/usage.ts';
import type { SessionRecord } from './session.ts';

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

export function usageFor(p: Persona, rec: SessionRecord): Record<string, unknown> | null {
  return usageUpdate(p, rec.usage);
}
