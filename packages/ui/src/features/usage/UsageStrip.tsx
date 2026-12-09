import {
  APP_NAME,
  type ChatItem,
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { buildTree, countTitle, subCounts } from '../../tabs/agent/sidebar.ts';
import {
  fmtMoney,
  fmtReset,
  fmtTokens,
  highestPct,
  primaryWindow,
  roundPct,
  weeklyWindow,
} from './format.ts';
import {
  type Activity,
  type CacheInfo,
  cacheInfo,
  deriveActivity,
  fmtCache,
  fmtElapsed,
  fmtIn,
  fmtResetLong,
  fmtTtl,
  type MeterTone,
  meterTone,
  type PlanProgress,
  planProgress,
  rereadWarning,
  showsResetInline,
  turnStart,
  windowShort,
  withChildren,
} from './statusbar.ts';
import { UsagePanel } from './UsagePanel.tsx';
import { type UsageSnapshot, useUsage } from './useUsage.ts';

const ORDER: ProviderId[] = ['claude', 'codex', 'gemini', 'kimi'];

function useNow(ms: number, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, active]);
  return now;
}

/**
 * Hand off to another provider when a limit is hit (D35). Never automatic: this only runs from a click.
 * W4's modal (ag-handoff) listens for `app:handoff` and calls preventDefault; without it we confirm here.
 */
export function useHandoff() {
  const { api, toast } = useApp();
  const [pending, setPending] = useState<{ sessionId: string; provider: ProviderId } | null>(null);
  const request = (sessionId: string, provider: ProviderId) => {
    const ev = new CustomEvent('app:handoff', { detail: { sessionId, provider }, cancelable: true });
    if (window.dispatchEvent(ev)) setPending({ sessionId, provider });
  };
  const confirm = async () => {
    if (!pending) return;
    try {
      await api.call('hub.handoff', pending);
      toast(`Started ${PROVIDERS[pending.provider].label}: it reads this chat`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setPending(null);
  };
  const modal = pending && (
    <div className="veil" data-testid="handoff-confirm">
      <div className="modal" style={{ width: 460 }}>
        <div className="hd">
          <Avatar provider={pending.provider} size="l" />
          <span className="ttl">Continue with {PROVIDERS[pending.provider].label}?</span>
        </div>
        <div className="bd">
          <div className="t2 sm">
            A new session starts with this chat as context. Nothing starts until you press Start: {APP_NAME}{' '}
            never hands off on its own, and the paused session stays where it is.
          </div>
        </div>
        <div className="ft">
          <button type="button" className="btn" onClick={() => setPending(null)}>
            Cancel
          </button>
          <button type="button" className="btn pri" onClick={confirm}>
            Start {PROVIDERS[pending.provider].label}
          </button>
        </div>
      </div>
    </div>
  );
  return { request, modal };
}

const pctStyle = (p: number): CSSProperties => ({ ['--p' as string]: Math.min(100, Math.max(0, p)) });

/** One meter: a 16px ring, the number, a short grey label. Grey by default, amber from 75 %, red from 90 %. */
function Meter({
  pct,
  label,
  tone,
  extra,
  text,
  onClick,
  testid,
  aria,
}: {
  pct: number;
  label: string;
  tone: MeterTone;
  /** The reset time, inline once the window is amber or red. */
  extra?: string | undefined;
  text?: string | undefined;
  onClick: () => void;
  testid: string;
  aria: string;
}) {
  return (
    <button
      type="button"
      className="sb-m"
      data-tone={tone}
      onClick={onClick}
      data-testid={testid}
      aria-label={aria}
    >
      <span className="sb-ring" style={pctStyle(pct)} />
      <span className="sb-v">{text ?? `${roundPct(pct)}%`}</span>
      <span className="sb-k">{label}</span>
      {extra && <span className="sb-k sb-x">· {extra}</span>}
    </button>
  );
}

const Flame = () => (
  <svg className="sb-ico" viewBox="0 0 16 16" aria-hidden="true">
    <path
      fill="currentColor"
      d="M8.6 1.2c.3 2.1-.8 3.2-1.9 4.3C5.6 6.6 4.5 7.7 4.5 9.8A3.5 3.5 0 0 0 8 13.3a3.5 3.5 0 0 0 3.5-3.5c0-1.3-.5-2.2-1-2.9-.2.9-.7 1.5-1.4 1.8.3-2.6-.2-5.2-.5-7.5Z"
    />
  </svg>
);
const Snow = () => (
  <svg className="sb-ico" viewBox="0 0 16 16" aria-hidden="true">
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      d="M8 1.8v12.4M2.6 4.9l10.8 6.2M2.6 11.1l10.8-6.2M6.3 2.9 8 4.4l1.7-1.5M6.3 13.1 8 11.6l1.7 1.5"
    />
  </svg>
);

/** Step bars: one per plan step (at most 8), done ones dim, the current one lit. */
function StepBars({ plan }: { plan: PlanProgress }) {
  const n = Math.min(plan.total, 8);
  const done = plan.total > n ? Math.round((plan.done / plan.total) * n) : plan.done;
  return (
    <span className="sb-steps" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static positional segments
        <i key={i} className={i < done ? 'd' : i === done && plan.current !== null ? 'c' : ''} />
      ))}
    </span>
  );
}

function Tip({ children }: { children: React.ReactNode }) {
  return (
    <div className="sb-tip" role="tooltip">
      {children}
    </div>
  );
}
const Row = ({ k, v, strong, tone }: { k: string; v: string; strong?: boolean; tone?: string }) => (
  <div className="row">
    {strong ? <b>{k}</b> : <span>{k}</span>}
    <span className={tone}>{v}</span>
  </div>
);

interface Props {
  /** The session whose composer this sits above. */
  sessionId?: string;
  provider?: ProviderId;
  /** The session's transcript: the plan, the running tool and how long the last turn took come from it. */
  items?: readonly ChatItem[];
  /** Files the agent changed, for "Done in 12m · 9 files changed". */
  files?: number;
  /** Pending approvals (any session): the one for this session names the command; sub-agents needing you count. */
  perms?: readonly PermissionRequest[];
  /** Selects a session in the sidebar (the sub-agents chip). */
  onSelect?: (id: string) => void;
}

/**
 * The status bar above the composer (docs/ui-rework/wireframe-statusbar-v2.html): what the agent is doing on the
 * left; on the right the 5h and 7d windows, context and (when it is not working) the prompt cache, all as the same
 * ring + number + label. Hover or focus a meter for exact figures; click the bar for the full panel.
 */
export function UsageStrip({ sessionId, provider, items = [], files = 0, perms = [], onSelect }: Props) {
  const snap = useUsage();
  const { api, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const handoff = useHandoff();
  // The command palette's "Usage: Show every provider".
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<{ id: string }>).detail?.id === 'usage.open' && setOpen(true);
    window.addEventListener('app:command', on);
    return () => window.removeEventListener('app:command', on);
  }, []);

  const session: SessionSummary | undefined = snap.sessions.find((s) => s.id === sessionId);
  const prov = provider ?? session?.provider ?? 'claude';
  const u = snap.usage.find((x) => x.provider === prov);
  const sess = sessionId ? u?.bySession?.[sessionId] : undefined;
  const ctx = sess?.context ?? u?.context;
  const state = session?.state ?? 'idle';
  const working = state === 'running' || state === 'starting';
  const cacheSrc = sess ?? (u?.cache ? u : undefined);
  const cacheSrcAt = cacheSrc && 'updatedAt' in cacheSrc ? cacheSrc.updatedAt : undefined;
  const cacheRaw = cacheSrc
    ? {
        cache: cacheSrc.cache,
        cacheExpiresAt: cacheSrc.cacheExpiresAt,
        cacheTtlSec: cacheSrc.cacheTtlSec,
        updatedAt: cacheSrcAt,
      }
    : undefined;
  const warmNow = cacheRaw?.cache === 'warm';
  const now = useNow(1000, working || warmNow);
  const cache = useMemo(() => cacheInfo(cacheRaw, now), [cacheRaw, now]);

  const plan = useMemo(() => planProgress(items), [items]);
  const myPerm = perms.find((p) => p.sessionId === sessionId);
  const tree = useMemo(() => buildTree(snap.sessions), [snap.sessions]);
  const subs = useMemo(
    () => (sessionId ? subCounts(tree, sessionId, new Set(perms.map((p) => p.sessionId))) : null),
    [tree, sessionId, perms],
  );
  const own = deriveActivity({
    state,
    items,
    statusLine: session?.statusLine,
    plan,
    approval: myPerm ? { title: myPerm.title, command: myPerm.detail.command } : undefined,
    limitHit: u?.limitHit,
    filesChanged: files,
  });

  const activity = withChildren(own, subs);

  const warn = rereadWarning(cache, ctx);
  const warnKey = sessionId ?? '';
  // A warm cache again (the next message was sent) lifts a dismissal.
  useEffect(() => {
    if (cache?.state === 'warm') setDismissed(null);
  }, [cache?.state]);

  if (!snap.loaded) return null;

  const others = ORDER.filter((p) => p !== prov);
  const handoffTarget = others.find((p) => {
    const o = snap.usage.find((x) => x.provider === p);
    return o?.login.status === 'signed-in' && !o.limitHit;
  });
  const native = session?.backend === 'claude-native';
  const toggle = () => setOpen((o) => !o);
  const compact = async () => {
    if (!sessionId) return;
    try {
      await api.call('session.prompt', { sessionId, text: '/compact' });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const planHandoff = () => sessionId && handoffTarget && handoff.request(sessionId, handoffTarget);

  const pw = primaryWindow(u);
  const wk = weeklyWindow(u);
  const windows = [pw, wk].filter((w): w is NonNullable<typeof pw> => Boolean(w && w.usedPct !== null));
  const ctxPct = ctx?.limitTokens ? Math.min(100, (ctx.usedTokens / ctx.limitTokens) * 100) : null;
  const spendOnly = windows.length === 0 && u?.spend;
  const showWarn = warn && dismissed !== warnKey && !working;
  const startedAt = working ? turnStart(items) : undefined;
  const elapsed = startedAt ? fmtElapsed(now - Date.parse(startedAt)) : '';
  const subsOn = subs && subs.total > 0;

  const openSubs = () => {
    if (!sessionId || !onSelect) return;
    const kids = snap.sessions.filter((s) => s.parentId === sessionId && !s.archived);
    const target =
      kids.find((s) => s.state === 'running' || s.state === 'starting' || s.state === 'waiting') ?? kids[0];
    if (target) onSelect(target.id);
  };

  return (
    <>
      <div
        className="sb-wrap"
        data-testid="usage-strip"
        data-state={activity.kind}
        data-open={open ? '1' : undefined}
      >
        {open && (
          <UsagePanel
            activeProvider={prov}
            sessionId={sessionId}
            onClose={() => setOpen(false)}
            plan={plan}
            cache={cache}
            reread={warn}
            onCompact={native ? () => void compact() : undefined}
            onHandoff={handoffTarget && sessionId ? planHandoff : undefined}
          />
        )}
        {showWarn && warn && (
          <div className="sb-alert" role="alert" data-testid="reread-warning">
            <Icon name="warn" size="s" />
            <span>
              Next message re-reads <b>{fmtTokens(warn.tokens)}</b> tokens
            </span>
            <span className="sp" />
            {native ? (
              <button type="button" className="sb-btn" onClick={() => void compact()}>
                Compact
              </button>
            ) : (
              handoffTarget && (
                <button type="button" className="sb-btn" onClick={planHandoff}>
                  Plan a handoff…
                </button>
              )
            )}
            <button type="button" className="sb-btn g" onClick={() => setDismissed(warnKey)}>
              Dismiss
            </button>
          </div>
        )}
        <div className={`sb${showWarn ? ' attached' : ''}`} data-tone={activity.kind}>
          <ActivityView
            activity={activity}
            plan={working ? plan : undefined}
            elapsed={elapsed}
            onToggle={toggle}
            subs={
              subsOn && subs
                ? {
                    active: subs.active,
                    total: subs.total,
                    needs: subs.needs,
                    onClick: onSelect ? openSubs : undefined,
                  }
                : undefined
            }
            onSwitch={handoffTarget && sessionId ? planHandoff : undefined}
            now={now}
          />
          <div className="sb-meters" data-slot={working && cache ? cache.state : undefined}>
            {windows.length > 0 && (
              <div className="sb-grp" data-testid="usage-rate">
                {windows.map((w) => {
                  const pct = w.usedPct as number;
                  return (
                    <Meter
                      key={w.id}
                      pct={pct}
                      tone={meterTone(pct)}
                      label={windowShort(w)}
                      extra={showsResetInline(pct) && w.resetsAt ? fmtReset(w.resetsAt) : undefined}
                      onClick={toggle}
                      testid={`meter-${w.id}`}
                      aria={`${w.label} limit ${roundPct(pct)}% used`}
                    />
                  );
                })}
                <Tip>
                  {windows.map((w, i) => (
                    <div key={w.id}>
                      {i > 0 && <hr />}
                      <Row k={w.label} v={`${roundPct(w.usedPct as number)}%`} strong />
                      {w.resetsAt ? (
                        <Row
                          k="Resets"
                          v={`${fmtResetLong(w.resetsAt)} · in ${fmtIn(Date.parse(w.resetsAt) - now)}`}
                        />
                      ) : (
                        <Row k="Resets" v="not reported" />
                      )}
                    </div>
                  ))}
                </Tip>
              </div>
            )}
            {spendOnly && u?.spend && (
              <div className="sb-grp">
                <button type="button" className="sb-m" onClick={toggle}>
                  <Icon name="key" size="s" />
                  <span className="sb-v">
                    {fmtMoney(u.spend.session ?? u.spend.today ?? u.spend.month ?? 0, u.spend.currency)}
                  </span>
                  <span className="sb-k">
                    {u.spend.session !== undefined
                      ? 'session'
                      : u.spend.today !== undefined
                        ? 'today'
                        : 'month'}
                  </span>
                </button>
              </div>
            )}
            {(ctx || cache) && (
              <div className="sb-grp">
                {ctx && (
                  <Meter
                    pct={ctxPct ?? 0}
                    tone={meterTone(ctxPct)}
                    label="ctx"
                    text={ctxPct === null ? fmtTokens(ctx.usedTokens) : undefined}
                    onClick={toggle}
                    testid="usage-ctx"
                    aria={`Context ${ctxPct === null ? fmtTokens(ctx.usedTokens) : `${roundPct(ctxPct)}% used`}`}
                  />
                )}
                {cache && !working && <CacheMeter cache={cache} onClick={toggle} />}
                <Tip>
                  {ctx && (
                    <>
                      <Row
                        k="Context"
                        v={`${fmtTokens(ctx.usedTokens)}${ctx.limitTokens ? ` / ${fmtTokens(ctx.limitTokens)}` : ''}`}
                        strong
                      />
                      {ctxPct !== null && <Row k="Used" v={`${roundPct(ctxPct)}%`} />}
                    </>
                  )}
                  {ctx && cache && <hr />}
                  {cache && <CacheTip cache={cache} />}
                </Tip>
              </div>
            )}
          </div>
          <button
            type="button"
            className="sb-chev"
            aria-expanded={open}
            aria-label={open ? 'Hide usage details' : 'Show usage details'}
            title={open ? 'Hide details' : 'Details'}
            onClick={toggle}
            data-testid="usage-toggle"
          >
            <Icon name={open ? 'cd' : 'cu'} size="s" />
          </button>
        </div>
      </div>
      {handoff.modal}
    </>
  );
}

/** Cache: flame + countdown while warm, snowflake when cold. Only when the agent is idle; while it works the space is kept as padding at the far left of the meters. */
function CacheMeter({ cache, onClick }: { cache: CacheInfo; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`sb-m sb-cache ${cache.state}`}
      onClick={onClick}
      data-testid="usage-cache"
      aria-label={
        cache.state === 'warm' ? `Cache warm, goes cold in ${fmtCache(cache.remainingMs)}` : 'Cache cold'
      }
    >
      {cache.state === 'warm' ? <Flame /> : <Snow />}
      {cache.state === 'warm' && <span className="sb-v">{fmtCache(cache.remainingMs)}</span>}
    </button>
  );
}

export function CacheTip({ cache }: { cache: CacheInfo }) {
  return (
    <>
      <Row k="Cache" v={cache.state} strong tone={cache.state === 'warm' ? 'sb-warm' : 'sb-cold'} />
      {cache.state === 'warm' ? (
        <Row k="Goes cold in" v={fmtCache(cache.remainingMs)} />
      ) : (
        <Row k="Next message" v="re-reads the context" />
      )}
      <Row k="Lifetime (TTL)" v={`${fmtTtl(cache.ttlSec)}${cache.estimated ? ' (estimate)' : ''}`} />
    </>
  );
}

/** The left group: the dot, the step bars and current step, the sub-agents chip. */
function ActivityView({
  activity: a,
  plan,
  elapsed,
  onToggle,
  subs,
  onSwitch,
  now,
}: {
  activity: Activity;
  plan: PlanProgress | undefined;
  elapsed: string;
  onToggle: () => void;
  subs: { active: number; total: number; needs: boolean; onClick: (() => void) | undefined } | undefined;
  onSwitch: (() => void) | undefined;
  now: number;
}) {
  const paused = a.kind === 'paused';
  const text = paused
    ? `Paused until ${a.until ? fmtReset(a.until, new Date(now)) : 'the limit resets'}`
    : a.text;
  const showPlan = a.kind === 'working' && plan && plan.current !== null;
  return (
    <div className="sb-act">
      <button
        type="button"
        className="sb-main"
        onClick={onToggle}
        aria-live="polite"
        data-testid="status-text"
      >
        {a.kind === 'working' ? (
          <span className="sb-dot pulse" />
        ) : a.kind === 'done' || a.kind === 'ready' ? (
          <span className="sb-ok">
            <Icon name="check" size="s" />
          </span>
        ) : (
          <span className={`sb-dot ${a.kind}`} />
        )}
        {showPlan && plan && <StepBars plan={plan} />}
        <span className={`sb-what${a.kind === 'working' ? ' live' : ''}`}>{text}</span>
        {a.kind === 'approval' && a.detail && <span className="sb-dim sb-mono sb-cut">{a.detail}</span>}
        {a.kind === 'working' && elapsed && <span className="sb-dim sb-el">{elapsed}</span>}
      </button>
      {paused && onSwitch && (
        <button type="button" className="sb-chip" onClick={onSwitch}>
          Switch agent
        </button>
      )}
      {subs && (
        <button
          type="button"
          className="sb-chip"
          onClick={subs.onClick}
          disabled={!subs.onClick}
          title={countTitle(subs.active, subs.total)}
          aria-label={`${countTitle(subs.active, subs.total)}. Show them in the sidebar`}
          data-testid="subs-chip"
          data-needs={subs.needs ? '1' : undefined}
        >
          <span className="sb-dots" aria-hidden="true">
            {Array.from({ length: Math.min(subs.total, 6) }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static positional dots
              <i key={i} className={i < subs.active ? 'r' : ''} />
            ))}
          </span>
          {subs.active}/{subs.total}
        </button>
      )}
      <button type="button" className="sb-fill" tabIndex={-1} aria-hidden="true" onClick={onToggle} />
    </div>
  );
}

/** The highest percentage over all providers, for the profile ring (sh-profile, ag-near-limit). */
export function useHighestUsage(): { pct: number; warn: boolean; snap: UsageSnapshot } {
  const snap = useUsage();
  const pct = highestPct(snap.usage);
  return { pct, warn: pct >= (snap.settings?.usageWarnPct ?? 90), snap };
}
