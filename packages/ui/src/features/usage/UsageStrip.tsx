import {
  APP_NAME,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type SessionSummary,
} from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import {
  fmtCountdown,
  fmtMinutes,
  fmtMoney,
  fmtReset,
  fmtTokens,
  highestPct,
  minutesLeftAtPace,
  primaryWindow,
  roundPct,
  SESSION_STATE_DOT,
  SESSION_STATE_LABEL,
  stripTone,
  weeklyWindow,
} from './format.ts';
import { UsagePanel } from './UsagePanel.tsx';
import { type UsageSnapshot, useUsage } from './useUsage.ts';

const PCOLOR: Record<ProviderId, string> = { claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' };
const ORDER: ProviderId[] = ['claude', 'codex', 'gemini', 'kimi'];

function useNow(ms: number, active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, active]);
  return now;
}

/** The compact status of another provider: its main window, API spend or n/a (never an estimate). */
function otherChipParts(u: ProviderUsage | undefined, warnPct: number): { text: string; tone: string } {
  const w = primaryWindow(u);
  let text = 'n/a';
  let tone = '';
  if (w && w.usedPct !== null) {
    text = `${roundPct(w.usedPct)}%`;
    if (u?.limitHit) tone = ' bad';
    else if (w.usedPct >= warnPct) tone = ' warn';
  } else if (u?.spend && (u.spend.today ?? u.spend.session ?? u.spend.month) !== undefined) {
    text = fmtMoney((u.spend.today ?? u.spend.session ?? u.spend.month) as number, u.spend.currency);
  }
  return { text, tone };
}
const otherChipText = (u: ProviderUsage | undefined) => otherChipParts(u, 100).text;

export function otherChip(u: ProviderUsage | undefined, provider: ProviderId, warnPct: number) {
  const { text, tone } = otherChipParts(u, warnPct);
  return (
    <span key={provider} className={`pchip${tone}`} title={`${PROVIDERS[provider].label}: ${text}`}>
      <Avatar provider={provider} size="s" />
      {text}
    </span>
  );
}

/**
 * The other providers as chips that shrink with the strip's width (container queries in components.css):
 * all of them, then the first plus "+N", then only "+N". Never clipped; the title lists every one.
 */
export function OtherChips({
  others,
  usage,
  warnPct,
}: {
  others: ProviderId[];
  usage: ProviderUsage[];
  warnPct: number;
}) {
  const ready = (p: ProviderId) => {
    const w = primaryWindow(usage.find((x) => x.provider === p));
    return w && w.usedPct !== null ? 0 : 1;
  };
  // Providers with a number to show come first, so the chips that survive are the useful ones.
  const sorted = [...others].sort((x, y) => ready(x) - ready(y));
  const all = sorted
    .map((p) => `${PROVIDERS[p].label}: ${otherChipText(usage.find((x) => x.provider === p))}`)
    .join(' · ');
  return (
    <span className="ochips" title={all}>
      {sorted.map((p, i) => (
        <span key={p} className={`oc oc${i}`}>
          {otherChip(
            usage.find((x) => x.provider === p),
            p,
            warnPct,
          )}
        </span>
      ))}
      {sorted.length > 1 && (
        <span className="pchip more more-b" title={`${sorted.length - 1} more providers`}>
          +{sorted.length - 1}
        </span>
      )}
      <span className="pchip more more-c" title={`${sorted.length} providers`}>
        +{sorted.length}
      </span>
    </span>
  );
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

interface Props {
  /** The session whose composer this sits above. */
  sessionId?: string;
  provider?: ProviderId;
  /** Plan progress, if the session knows it (step 3 of 4). */
  steps?: [number, number];
}

/**
 * D30: the status strip above the composer. Agent state, rate windows, context, cache, other providers.
 * W2 mounts `<UsageStrip sessionId provider />` in the Agent tab; it needs a positioned parent for its panel.
 */
export function UsageStrip({ sessionId, provider, steps }: Props) {
  const snap = useUsage();
  const [open, setOpen] = useState(false);
  const [hintGone, setHintGone] = useState<string | null>(() => localStorage.getItem(HINT_KEY));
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
  const warnPct = snap.settings?.usageWarnPct ?? 90;
  const tone = stripTone(u, warnPct);
  const now = useNow(1000, tone === 'limit');
  const sess = sessionId ? u?.bySession?.[sessionId] : undefined;
  const ctx = sess?.context ?? u?.context;
  const cache = sess?.cache ?? u?.cache;
  const others = ORDER.filter((p) => p !== prov);

  if (!snap.loaded) return null;

  const state = session?.state ?? 'idle';
  const live = state === 'running' || state === 'starting';
  const yolo = session?.mode === 'yolo';

  /* ---------- the limit banner replaces the strip (ag-limit) ---------- */
  if (tone === 'limit' && u?.limitHit) {
    const resets = u.limitHit.resetsAt ?? u.windows.find((w) => w.id === u.limitHit?.windowId)?.resetsAt;
    const wk = weeklyWindow(u);
    const w = u.windows.find((x) => x.id === u.limitHit?.windowId);
    const targets = others.filter((p) => {
      const o = snap.usage.find((x) => x.provider === p);
      return o?.login.status === 'signed-in' && !o.limitHit;
    });
    return (
      <>
        <div className="us-wrap">
          <div
            className="us limit"
            style={{
              flexDirection: 'column',
              alignItems: 'stretch',
              gap: 'var(--s2)',
              padding: 'var(--s3) var(--s3) var(--s3) var(--s4)',
              cursor: 'default',
            }}
            data-testid="usage-strip"
            data-tone="limit"
          >
            <div className="row">
              <span className="dot err" />
              <b>
                Paused · {PROVIDERS[prov].label} {w?.label ?? 'limit'} reached
              </b>
              {resets && (
                <>
                  <span className="t2">resets in</span>
                  <b className="mono" style={{ fontSize: 'var(--t-md)' }} data-testid="countdown">
                    {fmtCountdown(new Date(resets).getTime() - now)}
                  </b>
                  <span className="t3">
                    · {fmtReset(resets)}
                    {wk?.usedPct != null ? ` · weekly ${roundPct(wk.usedPct)}%` : ''}
                  </span>
                </>
              )}
              <span className="sp" />
              <OtherChips others={others} usage={snap.usage} warnPct={warnPct} />
            </div>
            {u.limitHit.message && (
              <div className="out mono xs t2" style={{ whiteSpace: 'pre-wrap' }} data-testid="limit-message">
                {u.limitHit.message}
              </div>
            )}
            <div className="t2 sm">Never automatic: hand off to another provider, which reads this chat.</div>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {targets.length === 0 && <span className="t3 xs">No other provider is signed in</span>}
              {targets.map((p, i) => (
                <button
                  type="button"
                  key={p}
                  className={`btn sm${i === 0 ? ' pri' : ''}`}
                  disabled={!sessionId}
                  onClick={() => sessionId && handoff.request(sessionId, p)}
                >
                  <Avatar provider={p} size="s" />
                  Hand off to {PROVIDERS[p].label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {handoff.modal}
      </>
    );
  }

  /* ---------- the normal strip ---------- */
  const pw = primaryWindow(u);
  const wk = weeklyWindow(u);
  const na = !u?.available || (!pw && !u?.spend);
  const api = !pw && !!u?.spend;
  const samples = pw ? snap.samples[`${prov}:${pw.id}`] : undefined;
  const left = tone === 'warn' && samples ? minutesLeftAtPace(samples, pw?.resetsAt) : undefined;
  const hintId = pw ? `${prov}:${pw.id}:${pw.resetsAt ?? ''}` : '';
  const showHint = tone === 'warn' && pw && hintGone !== hintId;
  const cls = `us${live && !yolo ? ' live' : ''}${tone === 'warn' ? ' warn' : ''}${yolo ? ' yolo' : ''}`;

  return (
    <>
      {showHint && pw && (
        <div
          className="row"
          style={{
            margin: '0 var(--s4) var(--s2)',
            padding: 'var(--s2) var(--s3)',
            borderRadius: 'var(--r2)',
            background: 'var(--warn-soft)',
            border: '1px solid var(--warn-line)',
          }}
          data-testid="near-limit-hint"
        >
          <Icon name="gauge" size="s" />
          <span className="sm">
            {PROVIDERS[prov].label} is at <b>{roundPct(pw.usedPct as number)}%</b> of its {pw.label} window.
            {left !== undefined && pw.resetsAt && (
              <>
                {' '}
                At this pace it runs out in about <b>{fmtMinutes(left)}</b>, then resets at{' '}
                {fmtReset(pw.resetsAt)}.
              </>
            )}
            {left === undefined && pw.resetsAt && <> It resets at {fmtReset(pw.resetsAt)}.</>}
          </span>
          <span className="sp" />
          {sessionId &&
            others.some((p) => snap.usage.find((x) => x.provider === p)?.login.status === 'signed-in') && (
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => {
                  const t = others.find(
                    (p) => snap.usage.find((x) => x.provider === p)?.login.status === 'signed-in',
                  );
                  if (t) handoff.request(sessionId, t);
                }}
              >
                Plan a handoff…
              </button>
            )}
          <button
            type="button"
            className="btn icon sm ghost"
            title="Dismiss"
            onClick={() => {
              localStorage.setItem(HINT_KEY, hintId);
              setHintGone(hintId);
            }}
          >
            <Icon name="x" size="s" />
          </button>
        </div>
      )}
      <div className="us-wrap">
        {open && <UsagePanel activeProvider={prov} sessionId={sessionId} onClose={() => setOpen(false)} />}
        {/* biome-ignore lint/a11y/useSemanticElements: the strip holds block content and nested chips; a <button> cannot */}
        <div
          className={cls}
          role="button"
          tabIndex={0}
          title="Usage · click for all providers"
          data-testid="usage-strip"
          data-tone={tone}
          data-na={na ? '1' : undefined}
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setOpen((o) => !o)}
        >
          <span className="sec">
            {yolo && (
              <span className="yolo-tag">
                <Icon name="bolt" size="s" />
                <span className="q-4">YOLO</span>
              </span>
            )}
            <span className={`dot ${SESSION_STATE_DOT[state]}`} />
            <b>{SESSION_STATE_LABEL[state]}</b>
            {steps && (
              <>
                <span className="steps">
                  {Array.from({ length: steps[1] }, (_, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: static positional segments
                    <i key={i} className={i < steps[0] - 1 ? 'on' : i === steps[0] - 1 ? 'cur' : ''} />
                  ))}
                </span>
                <span className="t2" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {steps[0]}/{steps[1]}
                </span>
              </>
            )}
          </span>
          <span className="div" />
          <span className="sec" data-testid="usage-rate">
            <Avatar provider={prov} size="s" />
            {api && u?.spend ? (
              <>
                <Icon name="key" size="s" />
                <b>
                  {u.spend.session !== undefined
                    ? fmtMoney(u.spend.session, u.spend.currency)
                    : fmtMoney(u.spend.today ?? 0, u.spend.currency)}
                </b>
                <span className="t3 q-1">{u.spend.session !== undefined ? 'this session' : 'today'}</span>
                {u.spend.month !== undefined && u.spend.budget ? (
                  <>
                    <span
                      className="bar"
                      style={{
                        ['--v' as string]: `${Math.min(100, (u.spend.month / u.spend.budget) * 100)}%`,
                        ['--bc' as string]: `var(--p-${PCOLOR[prov]})`,
                      }}
                    />
                    <span className="t2">{fmtMoney(u.spend.month, u.spend.currency)}</span>
                  </>
                ) : (
                  u.spend.month !== undefined && (
                    <span className="t2 q-1">{fmtMoney(u.spend.month, u.spend.currency)} this month</span>
                  )
                )}
              </>
            ) : na || !pw ? (
              <>
                <span className="bars" style={{ ['--pc' as string]: `var(--p-${PCOLOR[prov]})` }}>
                  <i className="meter na" style={{ ['--v' as string]: '0%' }} />
                  <i style={{ ['--v' as string]: '0%' }} />
                </span>
                <b className="t2">n/a</b>
                <span className="t3 q-1" title={u?.unavailableReason}>
                  limits not reported
                </span>
              </>
            ) : (
              <>
                <span
                  className={`bars${tone === 'warn' ? ' warn' : ''}`}
                  style={{ ['--pc' as string]: `var(--p-${PCOLOR[prov]})` }}
                >
                  <i
                    style={{
                      ['--v' as string]: `${pw.usedPct}%`,
                      ['--bc' as string]: `var(--p-${PCOLOR[prov]})`,
                    }}
                  />
                  <i style={{ ['--v' as string]: `${wk?.usedPct ?? 0}%` }} />
                </span>
                <b className={tone === 'warn' ? 'warn-t' : ''}>{roundPct(pw.usedPct as number)}%</b>
                {wk?.usedPct != null && <span className="t3 q-2">· {roundPct(wk.usedPct)}% wk</span>}
                {tone === 'warn' && left !== undefined ? (
                  <span className="warn-t">· ~{fmtMinutes(left)} left</span>
                ) : (
                  pw.resetsAt && (
                    <span className="t3 row q-2" style={{ gap: 3 }}>
                      <Icon name="refresh" size="s" />
                      {fmtReset(pw.resetsAt)}
                    </span>
                  )
                )}
              </>
            )}
          </span>
          {/* Narrow screens keep state, window and the provider chips; the panel has the rest. */}
          {
            <>
              <span className="div q-3" />
              <span className="sec q-3" data-testid="usage-ctx">
                {ctx ? (
                  <>
                    {
                      <span
                        className="bar"
                        style={{
                          ['--v' as string]: `${ctx.limitTokens ? Math.min(100, (ctx.usedTokens / ctx.limitTokens) * 100) : 0}%`,
                          ['--bc' as string]: '#7aa7ff',
                        }}
                      />
                    }
                    <b>{fmtTokens(ctx.usedTokens)}</b>
                    <span className="t3 q-2">ctx</span>
                  </>
                ) : (
                  <>
                    <span className="bar meter na" style={{ flex: 'none' }} />
                    <span className="t3 q-2">ctx n/a</span>
                  </>
                )}
              </span>
              <span className="div q-3" />
              <span className="sec q-3" data-testid="usage-cache">
                {cache ? (
                  <>
                    <span className={`dot ${cache === 'warm' ? 'ok' : 'cold'}`} title={`cache ${cache}`} />
                    <span className="t2 q-2">{cache}</span>
                  </>
                ) : (
                  <span className="t3 q-2">cache —</span>
                )}
              </span>
            </>
          }
          <span className="sp" />
          <span className="sec" style={{ gap: 4 }}>
            <OtherChips others={others} usage={snap.usage} warnPct={warnPct} />
            <Icon name={open ? 'cd' : 'cu'} size="s" />
          </span>
        </div>
      </div>
      {handoff.modal}
    </>
  );
}

const HINT_KEY = `${APP_NAME}.usageHintDismissed`;

/** The highest percentage over all providers, for the profile ring (sh-profile, ag-near-limit). */
export function useHighestUsage(): { pct: number; warn: boolean; snap: UsageSnapshot } {
  const snap = useUsage();
  const pct = highestPct(snap.usage);
  return { pct, warn: pct >= (snap.settings?.usageWarnPct ?? 90), snap };
}
