import {
  type ChatItem,
  formatTool,
  type PlanEntry,
  type ProviderUsage,
  type SessionState,
  type SessionSummary,
} from '@aieditor/shared';

/** Pure parts of the status bar (docs/ui-rework/wireframe-statusbar-v2.html). Nothing here invents a number. */

/* ---------------- meters ---------------- */

export const METER_WARN_PCT = 75;
export const METER_BAD_PCT = 90;

export type MeterTone = 'ok' | 'warn' | 'bad';

/** Grey by default, amber from 75 %, red from 90 %. */
export function meterTone(
  pct: number | null | undefined,
  warn = METER_WARN_PCT,
  bad = METER_BAD_PCT,
): MeterTone {
  if (pct === null || pct === undefined) return 'ok';
  const p = Math.round(pct);
  return p >= bad ? 'bad' : p >= warn ? 'warn' : 'ok';
}

/** The reset time is shown inline next to a window only once it is amber or red. */
export const showsResetInline = (pct: number | null | undefined): boolean => meterTone(pct) !== 'ok';

/** Short label for a window: the 5-hour and weekly windows read "5h" / "7d", others keep a short form of their own. */
export function windowShort(w: { id: string; label: string }): string {
  if (w.id === 'session') return '5h';
  if (w.id === 'weekly') return '7d';
  const l = w.label.trim();
  return l.length <= 4 ? l : (l.split(/[\s-]/)[0] ?? l).slice(0, 4).toLowerCase();
}

/* ---------------- cache ---------------- */

/** Anthropic's default prompt-cache lifetime when the CLI does not say. */
export const DEFAULT_CACHE_TTL_SEC = 300;

export interface CacheInfo {
  state: 'warm' | 'cold';
  /** Time until it goes cold; 0 when cold. */
  remainingMs: number;
  ttlSec: number;
  /** True when the expiry was worked out from the last report plus a TTL, not reported by the CLI. */
  estimated: boolean;
}

/**
 * Warm/cold plus the countdown. The expiry is the CLI's own `expires_at` when it reports one; otherwise
 * last request (the report time) + TTL, where the TTL is the CLI's `ttl` or the 5-minute default.
 * No cache report at all → null (the bar shows nothing rather than a guess).
 */
export function cacheInfo(
  c:
    | { cache?: 'warm' | 'cold'; cacheExpiresAt?: string; cacheTtlSec?: number; updatedAt?: string }
    | undefined,
  now: number,
): CacheInfo | null {
  if (!c?.cache) return null;
  const ttlSec = c.cacheTtlSec && c.cacheTtlSec > 0 ? c.cacheTtlSec : DEFAULT_CACHE_TTL_SEC;
  const reported = c.cacheExpiresAt ? Date.parse(c.cacheExpiresAt) : Number.NaN;
  const base = c.updatedAt ? Date.parse(c.updatedAt) : Number.NaN;
  const expires = !Number.isNaN(reported) ? reported : Number.isNaN(base) ? Number.NaN : base + ttlSec * 1000;
  const estimated = Number.isNaN(reported);
  if (c.cache === 'cold') return { state: 'cold', remainingMs: 0, ttlSec, estimated };
  if (Number.isNaN(expires)) return { state: 'warm', remainingMs: ttlSec * 1000, ttlSec, estimated: true };
  const remainingMs = expires - now;
  if (remainingMs <= 0) return { state: 'cold', remainingMs: 0, ttlSec, estimated };
  return { state: 'warm', remainingMs, ttlSec, estimated };
}

/** "3:12" (m:ss), "1:02:09" over an hour. */
export function fmtCache(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** "5 min", "1 h" */
export const fmtTtl = (sec: number): string =>
  sec >= 3600 ? `${Math.round(sec / 3600)} h` : `${Math.round(sec / 60)} min`;

/** The context size from which a cold cache is worth warning about: this many tokens or half the window. */
export const REREAD_TOKENS = 150_000;
export const REREAD_FRACTION = 0.5;

/** The one warning: the cache is cold and the next message has to re-read a big context. */
export function rereadWarning(
  cache: CacheInfo | null,
  ctx: { usedTokens: number; limitTokens?: number } | undefined,
): { tokens: number } | null {
  if (cache?.state !== 'cold' || !ctx) return null;
  const big =
    ctx.usedTokens >= REREAD_TOKENS ||
    (ctx.limitTokens ? ctx.usedTokens / ctx.limitTokens >= REREAD_FRACTION : false);
  return big ? { tokens: ctx.usedTokens } : null;
}

/* ---------------- plan ---------------- */

export interface PlanProgress {
  entries: PlanEntry[];
  done: number;
  total: number;
  /** Index of the step in progress (else the first pending one); null when all are done. */
  current: number | null;
  /** Present-tense title of the current step. */
  title: string | undefined;
}

/**
 * The agent's own plan: the newest `plan` item (Claude Code's TodoWrite is turned into one by the daemon,
 * ACP backends send them natively). Undefined when there is none or it is empty.
 */
export function planProgress(items: readonly ChatItem[]): PlanProgress | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind !== 'plan') continue;
    const entries = it.entries;
    if (entries.length === 0) return undefined;
    const done = entries.filter((e) => e.status === 'completed').length;
    let current: number | null = entries.findIndex((e) => e.status === 'in_progress');
    if (current < 0) current = entries.findIndex((e) => e.status !== 'completed');
    const cur = current >= 0 ? entries[current] : undefined;
    return {
      entries,
      done,
      total: entries.length,
      current: cur ? current : null,
      title: cur ? (cur.status === 'in_progress' ? (cur.activeForm ?? cur.content) : cur.content) : undefined,
    };
  }
  return undefined;
}

/* ---------------- activity ---------------- */

/** ISO time the current turn started: the newest user message. */
export function turnStart(items: readonly ChatItem[]): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind === 'user' && it.delivery !== 'queued') return it.sentAt ?? it.at;
  }
  return undefined;
}

/** Length of the last finished turn: its user message to the last thing the agent did after it. */
export function lastTurnMs(items: readonly ChatItem[]): number | undefined {
  let end: number | undefined;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (!it) continue;
    if (it.kind === 'user') {
      if (end === undefined) return undefined;
      const start = Date.parse(it.sentAt ?? it.at);
      return Number.isNaN(start) || end < start ? undefined : end - start;
    }
    if (end === undefined && it.kind !== 'system') {
      const t = Date.parse(it.kind === 'tool' ? (it.toolCall.endedAt ?? it.toolCall.startedAt) : it.at);
      if (!Number.isNaN(t)) end = t;
    }
  }
  return undefined;
}

/** "12m", "45s", "1h 05m" */
export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Elapsed clock for the working row: "40s", "5m 52s", "1h 03m". */
export function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Tool title → what a person reads: `Bash(npm test)` → "Running npm test", a bare path → "Editing …" is the kind's job. */
export function actionText(
  s: Pick<SessionSummary, 'statusLine'>,
  items: readonly ChatItem[],
): string | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it?.kind === 'user') break;
    if (it?.kind === 'tool' && (it.toolCall.status === 'running' || it.toolCall.status === 'pending')) {
      return toolPhrase(it.toolCall.kind, it.toolCall.title);
    }
  }
  const line = s.statusLine?.trim();
  return line && line !== 'running' && line !== 'working' ? line : undefined;
}

function toolPhrase(kind: string, title: string): string {
  const t = formatTool(kind, title).text;
  switch (kind) {
    case 'edit':
      return t.replace(/^(Edit|Write)\b/, (v) => (v === 'Edit' ? 'Editing' : 'Writing'));
    case 'read':
      return t.replace(/^Read\b/, 'Reading');
    case 'delete':
      return t.replace(/^Delete\b/, 'Deleting');
    case 'execute':
      return `Running ${t}`;
    case 'search':
      return t.replace(/^Search\b/, 'Searching');
    case 'fetch':
      return t.startsWith('Search') ? t.replace(/^Search\b/, 'Searching') : `Fetching ${t}`;
    default:
      return t || 'Working';
  }
}

export type Activity =
  | { kind: 'working'; text: string }
  | { kind: 'approval'; text: string; detail?: string }
  | { kind: 'paused'; until?: string }
  | { kind: 'done'; text: string }
  | { kind: 'stopped'; text: string }
  | { kind: 'failed'; text: string }
  | { kind: 'ready'; text: string };

/** What the left group says. Words appear for the current step, an approval, a pause or the outcome, nothing else. */
export function deriveActivity(o: {
  state: SessionState;
  items: readonly ChatItem[];
  statusLine?: string | undefined;
  plan?: PlanProgress | undefined;
  approval?: { title: string; command?: string | undefined } | undefined;
  limitHit?: ProviderUsage['limitHit'] | undefined;
  filesChanged: number;
}): Activity {
  const { state } = o;
  if (o.limitHit) return { kind: 'paused', ...(o.limitHit.resetsAt ? { until: o.limitHit.resetsAt } : {}) };
  if (o.approval || state === 'waiting') {
    const detail = o.approval?.command ?? (o.approval ? o.approval.title : undefined);
    return { kind: 'approval', text: 'Waiting for your approval', ...(detail ? { detail } : {}) };
  }
  if (state === 'running' || state === 'starting') {
    const planOpen = o.plan && o.plan.current !== null;
    const text =
      (planOpen ? o.plan?.title : undefined) ??
      actionText({ statusLine: o.statusLine }, o.items) ??
      'Working';
    return { kind: 'working', text };
  }
  if (state === 'error') {
    const why = o.statusLine && o.statusLine !== 'stopped with an error' ? `: ${o.statusLine}` : '';
    return { kind: 'failed', text: `Failed${why}` };
  }
  if (state === 'stopped') return { kind: 'stopped', text: 'Stopped' };
  const ms = lastTurnMs(o.items);
  if (ms === undefined) return { kind: 'ready', text: 'Ready' };
  const files =
    o.filesChanged > 0 ? ` · ${o.filesChanged} file${o.filesChanged === 1 ? '' : 's'} changed` : '';
  return { kind: 'done', text: `Done in ${fmtDuration(ms)}${files}` };
}

/**
 * A finished parent whose sub-agents still run is not done: Claude's background sub-agents outlive the
 * parent's turn. Only the calm outcomes (done, ready) are replaced; working, approval, failures stay.
 */
export function withChildren(
  a: Activity,
  subs: { active: number; waiting: number; activeKinds: string } | null | undefined,
): Activity {
  if (!subs || subs.active === 0 || (a.kind !== 'done' && a.kind !== 'ready')) return a;
  return subs.waiting > 0
    ? {
        kind: 'approval',
        text: `${subs.waiting} sub-agent${subs.waiting === 1 ? '' : 's'} need${subs.waiting === 1 ? 's' : ''} you`,
      }
    : { kind: 'working', text: `Waiting on ${subs.activeKinds}` };
}

/* ---------------- tooltip text ---------------- */

/** "Mon 09:00" (this week), "23:10" (today), "Dec 21 09:00". */
export function fmtResetLong(iso: string | undefined, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return hm;
  if (d.getTime() - now.getTime() < 6 * 86_400_000)
    return `${d.toLocaleDateString('en', { weekday: 'short' })} ${hm}`;
  return `${d.toLocaleDateString('en', { month: 'short', day: 'numeric' })} ${hm}`;
}

/** "2h 14m", "14m", "3d 2h", "<1m". */
export function fmtIn(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
