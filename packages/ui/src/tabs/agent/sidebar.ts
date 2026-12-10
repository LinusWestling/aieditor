import {
  APP_NAME,
  formatTool,
  modelLabel,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { isLive } from './archive.ts';

/** "Opus 5.5 · high"; an unknown model reads "Claude Code · default". Effort is shown only when known. */
export function agentParts(
  s: { provider: ProviderId; model?: string | undefined; effort?: string | undefined },
  models?: Parameters<typeof modelLabel>[1],
): { model: string; effort?: string } {
  const model = s.model ? modelLabel(s.model, models) : `${PROVIDERS[s.provider].label} · default`;
  return s.effort ? { model, effort: s.effort } : { model };
}

export function agentLabel(
  s: { provider: ProviderId; model?: string | undefined; effort?: string | undefined },
  models?: Parameters<typeof modelLabel>[1],
): string {
  const { model, effort } = agentParts(s, models);
  return effort ? `${model} · ${effort}` : model;
}

/** Compact age: now, 5m, 3h, yesterday, 4d. */
export function formatAgo(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const sec = Math.max(0, Math.round((nowMs - t) / 1000));
  if (sec < 45) return 'now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d}d`;
}

export interface Tree {
  roots: SessionSummary[];
  kids: Map<string, SessionSummary[]>;
}

/** Roots (no parent, or a parent that is not in `list`) and each session's children, oldest first. */
export function buildTree(list: SessionSummary[]): Tree {
  const ids = new Set(list.map((s) => s.id));
  const kids = new Map<string, SessionSummary[]>();
  const roots: SessionSummary[] = [];
  for (const s of [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (s.parentId && ids.has(s.parentId)) kids.set(s.parentId, [...(kids.get(s.parentId) ?? []), s]);
    else roots.push(s);
  }
  return { roots, kids };
}

/** All non-archived sessions below `id` in a built tree. */
export function below(tree: Tree, id: string): SessionSummary[] {
  const out: SessionSummary[] = [];
  for (const c of tree.kids.get(id) ?? []) {
    if (c.archived) continue;
    out.push(c, ...below(tree, c.id));
  }
  return out;
}

/** "2/4": of the sub-sessions below `id` (archived ones not counted), how many are active. */
/**
 * What a child is. A sub-session is a full session of its own (started through the hub: its own agent,
 * chat and mode, it can be opened and messaged). A sub-agent runs inside its parent's CLI (Claude's
 * Agent tool, Codex's sub-agents) and only shows what it did.
 */
export type ChildKind = 'session' | 'agent';
export const childKind = (s: SessionSummary): ChildKind => (s.origin === 'subagent' ? 'agent' : 'session');

/** "1 sub-session, 2 sub-agents": only the kinds present, in that order. */
export function kindsText(list: SessionSummary[]): string {
  const n = { session: 0, agent: 0 };
  for (const c of list) n[childKind(c)] += 1;
  return (['session', 'agent'] as const)
    .filter((k) => n[k] > 0)
    .map((k) => `${n[k]} sub-${k}${n[k] === 1 ? '' : 's'}`)
    .join(', ');
}

export function subCounts(tree: Tree, id: string, perms: ReadonlySet<string> = new Set()) {
  const all = below(tree, id);
  const live = all.filter(isLive);
  const stopping = live.filter((c) => c.statusLine === 'stopping');
  const remaining = live.filter((c) => c.statusLine !== 'stopping');
  const waiting = remaining.filter((c) => c.state === 'waiting' || perms.has(c.id)).length;
  return {
    total: all.length,
    active: live.length,
    waiting,
    stopping: stopping.length,
    working: remaining.length - waiting,
    needs: waiting > 0 || all.some((c) => c.statusLine !== 'stopping' && perms.has(c.id)),
    kinds: kindsText(all),
    activeKinds: kindsText(remaining),
    stoppingKinds: kindsText(stopping),
  };
}

/**
 * A parent whose own turn is over (idle/done) while children still run is not "Done": Claude's background
 * sub-agents outlive the parent's turn. Returns what its row says, or null when the parent speaks for itself.
 */
export function parentActivity(
  own: Pick<SessionSummary, 'state' | 'archived'>,
  c: ReturnType<typeof subCounts>,
): { text: string; tone: 'run' | 'need' } | null {
  if (own.archived || c.active === 0 || own.state === 'error' || isLive(own)) return null;
  if (c.waiting > 0) return { text: `${c.waiting} needs you`, tone: 'need' };
  return c.working > 0
    ? { text: `${c.activeKinds} working`, tone: 'run' }
    : { text: `${c.stoppingKinds} stopping`, tone: 'run' };
}

/** A status line as a person reads it: `Bash(cd /x && npm test)` becomes `npm test`. */
export function cleanLine(line: string): string {
  return /^[A-Za-z_][\w-]*\(/.test(line.trim()) ? formatTool('other', line).text : line;
}

/** "8s", "3m", "1h": how long a running command has been going. */
export function elapsedShort(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return `${s}s`;
  return s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
}

export const countTitle = (active: number, total: number, kinds?: string) =>
  `${active} of ${total} active${kinds ? ` · ${kinds}` : ''}`;

/** Does the session, or what it ran lately, match the (lower-cased) filter text? */
export function matchesFilter(s: SessionSummary, q: string): boolean {
  if (!q) return true;
  const hay = [s.title, s.statusLine ?? '', agentLabel(s), ...(s.recent ?? []).map((r) => r.title)];
  return hay.some((h) => h.toLowerCase().includes(q));
}

/* Which parents the user folded (their sub-sessions hidden), kept per session across restarts. */
const COLLAPSED_KEY = `${APP_NAME}.sessions.collapsed`;
export function readCollapsed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
export function writeCollapsed(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...ids]));
  } catch {}
}

/* Sidebar width: dragged by its right edge, kept between 240 and 520. */
export const SIDE_MIN = 240;
export const SIDE_MAX = 520;
export const SIDE_DEFAULT = 360;
const WIDTH_KEY = `${APP_NAME}.sidebar.width`;
export const clampSide = (w: number) => Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(w)));
export function readSideWidth(): number {
  try {
    const n = Number(localStorage.getItem(WIDTH_KEY));
    return Number.isFinite(n) && n > 0 ? clampSide(n) : SIDE_DEFAULT;
  } catch {
    return SIDE_DEFAULT;
  }
}
export function writeSideWidth(w: number): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(clampSide(w)));
  } catch {}
}
