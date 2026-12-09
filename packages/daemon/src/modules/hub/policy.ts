import { HUB_LIMITS, type ProviderId, type SessionState, type SessionSummary } from '@aieditor/shared';

/**
 * Hub spawn policy (D24, D33; ARCHITECTURE §4.4). Pure functions, so every rule has a unit test.
 * The daemon decides; agent-side permission prompts are irrelevant (they vary by CLI and can be
 * auto-allowed). The policy is re-evaluated when a human approves.
 */

export interface HubLimits {
  maxDepth: number;
  maxRunningChildren: number;
}

/** Settings may lower the limits (ag-auto popover) but never raise depth past D24's 2 or children past 6. */
export function effectiveLimits(fromSettings: Partial<HubLimits> | undefined): HubLimits {
  const depth = Math.trunc(fromSettings?.maxDepth ?? HUB_LIMITS.maxDepth);
  const kids = Math.trunc(fromSettings?.maxRunningChildren ?? HUB_LIMITS.maxRunningChildren);
  return {
    maxDepth: clamp(depth, 1, HUB_LIMITS.maxDepth),
    maxRunningChildren: clamp(kids, 1, 6),
  };
}
const clamp = (n: number, lo: number, hi: number) =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : hi;

/** States in which a child still counts against the parent's running-children limit. */
const LIVE: ReadonlySet<SessionState> = new Set(['starting', 'running', 'waiting', 'idle']);

/**
 * A child counts as running until it stops or sends its final report. An idle child that has not
 * reported yet still holds a CLI and may be prompted again, so it counts.
 */
export function countRunningChildren(children: SessionSummary[], finished: ReadonlySet<string>): number {
  return children.filter((c) => LIVE.has(c.state) && !finished.has(c.id)).length;
}

export const KIMI_REASON = 'Kimi membership: interactive use only';
export const DEPTH_REASON = (max: number) => `Spawn depth limit reached (max depth ${max})`;
export const LIMIT_REASON = (n: number, max: number) => `Limit reached: ${n} of ${max} children running`;
export const NO_AUTO_REASON = 'Auto-delegate is off for this session';

export interface SpawnCheckInput {
  parent: Pick<SessionSummary, 'depth' | 'autoDelegate'>;
  provider: ProviderId;
  /** Parent's running children right now, including approved spawns still starting. */
  runningChildren: number;
  limits: HubLimits;
}

export interface SpawnDecision {
  /** False: refused outright, no approval card (depth limit is hard, D24 "max depth 2"). */
  allowed: boolean;
  /** True: auto-delegate may start it without asking. */
  autoApprovable: boolean;
  /** Why a human is needed, or why it is refused. The first applicable rule wins. */
  reason?: string;
  limitReached: boolean;
  /** Depth the child would get. */
  depth: number;
}

export function checkSpawn(i: SpawnCheckInput): SpawnDecision {
  const depth = i.parent.depth + 1;
  const limitReached = i.runningChildren >= i.limits.maxRunningChildren;
  if (depth > i.limits.maxDepth) {
    return {
      allowed: false,
      autoApprovable: false,
      reason: DEPTH_REASON(i.limits.maxDepth),
      limitReached,
      depth,
    };
  }
  // Order matters for the reason shown on the card: Kimi first (D33), then the limit, then the toggle.
  if (i.provider === 'kimi')
    return { allowed: true, autoApprovable: false, reason: KIMI_REASON, limitReached, depth };
  if (limitReached) {
    return {
      allowed: true,
      autoApprovable: false,
      reason: LIMIT_REASON(i.runningChildren, i.limits.maxRunningChildren),
      limitReached,
      depth,
    };
  }
  if (!i.parent.autoDelegate)
    return { allowed: true, autoApprovable: false, reason: NO_AUTO_REASON, limitReached, depth };
  return { allowed: true, autoApprovable: true, limitReached, depth };
}

export interface ApprovalCheckInput extends SpawnCheckInput {
  /** The card the human saw already said the limit was reached ("Start anyway, this once"). */
  sawLimit: boolean;
}

/**
 * Re-check after a human approves (§4.4). Depth is always enforced. The running-children limit
 * may only be passed when the human saw it on the card; if the limit was reached in the meantime,
 * the approval is refused so the card can update and ask again.
 */
export function checkApproval(
  i: ApprovalCheckInput,
): { ok: true } | { ok: false; reason: string; limitReached: boolean } {
  const d = checkSpawn(i);
  if (!d.allowed) return { ok: false, reason: d.reason ?? 'refused', limitReached: d.limitReached };
  if (d.limitReached && !i.sawLimit) {
    return {
      ok: false,
      reason: LIMIT_REASON(i.runningChildren, i.limits.maxRunningChildren),
      limitReached: true,
    };
  }
  return { ok: true };
}
