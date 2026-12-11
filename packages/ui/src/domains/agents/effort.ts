/** Effort names the CLIs use, lowest first; only used to find the closest level a backend does take. */
const LADDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/**
 * The wanted effort on a backend that takes `levels`: itself, else the closest one (ties go lower), else
 * the backend's default. Unknown levels (not probed yet) keep the wish as it is.
 */
export function clampEffort(
  want: string | undefined,
  levels: string[] | undefined,
  fallback?: string,
): string | undefined {
  if (!want || !levels?.length || levels.includes(want)) return want;
  const at = LADDER.indexOf(want);
  let best: { level: string; far: number; rank: number } | undefined;
  for (const level of levels) {
    const rank = LADDER.indexOf(level);
    if (at < 0 || rank < 0) continue;
    const far = Math.abs(rank - at);
    if (!best || far < best.far || (far === best.far && rank < best.rank)) best = { level, far, rank };
  }
  return best?.level ?? (fallback && levels.includes(fallback) ? fallback : undefined);
}

const SHORT: Record<string, string> = { minimal: 'Min', medium: 'Med', xhigh: 'XHigh' };

/** Compact segment label: "Low", "Med", "XHigh". */
export function effortLabel(level: string): string {
  return SHORT[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
}

const LONG: Record<string, string> = { xhigh: 'X-High' };

/** Full name for prose and the agent chip: "Medium", "X-High". */
export function effortName(level: string): string {
  return LONG[level] ?? level.charAt(0).toUpperCase() + level.slice(1);
}

/** The draft's agent chip: the model, plus the effort when the backend takes one ("Opus · Medium effort"). */
export function agentChip(model: string, effort: string | undefined): string {
  return effort ? `${model} · ${effortName(effort)} effort` : model;
}
