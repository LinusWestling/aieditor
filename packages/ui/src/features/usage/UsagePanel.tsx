import { APP_NAME, PROVIDERS, type ProviderId, type ProviderUsage } from '@aieditor/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { fmtAgo, fmtMoney, fmtReset, fmtTokens, roundPct } from './format.ts';
import { type CacheInfo, fmtCache, fmtTtl, type PlanProgress } from './statusbar.ts';
import { useUsage } from './useUsage.ts';

const ORDER: ProviderId[] = ['claude', 'codex', 'gemini', 'kimi'];
const PCOLOR: Record<ProviderId, string> = { claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' };

const loginLabel = (u: ProviderUsage | undefined): string => {
  if (!u) return 'not detected';
  const { status, method } = u.login;
  if (status === 'signed-in')
    return method === 'api-key'
      ? 'API key'
      : method === 'subscription' || method === 'native'
        ? 'signed in'
        : 'signed in';
  if (status === 'expired') return 'login expired';
  if (status === 'signed-out') return 'not signed in';
  return 'login unknown';
};

export function Meter({
  label,
  pct,
  resets,
  provider,
}: {
  label: string;
  pct: number | null;
  resets?: string;
  provider: ProviderId;
}) {
  if (pct === null)
    return (
      <div className="mline">
        <span>{label}</span>
        <span className="meter na" />
        <b className="t3">n/a</b>
        <span className="rs">not reported</span>
      </div>
    );
  return (
    <div className="mline">
      <span>{label}</span>
      <span
        className={`meter ${pct >= 90 ? 'warn' : 'p'}`}
        style={{ ['--v' as string]: `${pct}%`, ['--pc' as string]: `var(--p-${PCOLOR[provider]})` }}
      />
      <b>{roundPct(pct)}%</b>
      <span className="rs">{resets ? `↻ ${fmtReset(resets)}` : ''}</span>
    </div>
  );
}

/** "Max plan · signed in"; the method is dropped when the plan label already says it ("Gemini CLI · API key"). */
function loginLine(u?: ProviderUsage): string {
  const label = loginLabel(u);
  const plan = u?.login.plan;
  if (plan && label && plan.toLowerCase().includes(label.toLowerCase())) return plan;
  return [plan, label].filter(Boolean).join(' · ');
}

function ProviderCard({
  provider,
  u,
  active,
  sessionId,
  live,
}: {
  provider: ProviderId;
  u: ProviderUsage | undefined;
  active: boolean;
  sessionId?: string;
  /** This session's live cache countdown and its actions (the active card only). */
  live?: { cache: CacheInfo | null; actions: React.ReactNode };
}) {
  const sess = sessionId ? u?.bySession?.[sessionId] : undefined;
  // Other providers show their latest session's context (labelled), so a card is never blank.
  const ctx = sess?.context ?? u?.context;
  const ctxLabel = sess?.context || active ? 'context' : 'last session';
  const cache = sess?.cache ?? (active ? u?.cache : undefined);
  const windows = u?.windows ?? [];
  const reported = windows.filter((w) => w.usedPct !== null);
  return (
    <div
      className="card pad stack"
      style={{ gap: 6, ...(active ? { boxShadow: 'var(--sel-ring)', borderColor: 'var(--ac-line)' } : {}) }}
      data-testid={`usage-card-${provider}`}
    >
      <div className="row">
        <Avatar provider={provider} size="l" />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row">
            <b className="sm">{PROVIDERS[provider].label}</b>
            {active && (
              <span className="chip ac" style={{ height: 18 }}>
                this session
              </span>
            )}
            {u?.limitHit && (
              <span className="chip bad" style={{ height: 18 }}>
                limit hit
              </span>
            )}
          </div>
          <div className="t3 xs ell">{loginLine(u)}</div>
        </div>
      </div>
      {reported.map((w) => (
        <Meter key={w.id} label={w.label} pct={w.usedPct} resets={w.resetsAt} provider={provider} />
      ))}
      {u?.spend && (
        <div className="row xs t2" style={{ marginTop: 2 }}>
          <Icon name="key" size="s" />
          {[
            u.spend.session !== undefined && `${fmtMoney(u.spend.session, u.spend.currency)} this session`,
            u.spend.today !== undefined && `${fmtMoney(u.spend.today, u.spend.currency)} today`,
            u.spend.month !== undefined &&
              `${fmtMoney(u.spend.month, u.spend.currency)}${u.spend.budget ? ` of ${fmtMoney(u.spend.budget, u.spend.currency)}` : ''} this month`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
      {u?.spend?.month !== undefined && u.spend.budget ? (
        <div className="mline">
          <span>month</span>
          <span
            className="meter p"
            style={{
              ['--v' as string]: `${Math.min(100, (u.spend.month / u.spend.budget) * 100)}%`,
              ['--pc' as string]: `var(--p-${PCOLOR[provider]})`,
            }}
          />
          <b>{roundPct((u.spend.month / u.spend.budget) * 100)}%</b>
          <span className="rs">of budget</span>
        </div>
      ) : null}
      {ctx && (
        <div className="mline">
          <span>{ctxLabel}</span>
          <span
            className="meter"
            style={{
              ['--v' as string]: `${ctx.limitTokens ? Math.min(100, (ctx.usedTokens / ctx.limitTokens) * 100) : 0}%`,
              ['--bc' as string]: '#7aa7ff',
            }}
          />
          <b>{fmtTokens(ctx.usedTokens)}</b>
          <span className="rs">{ctx.limitTokens ? `of ${fmtTokens(ctx.limitTokens)}` : ''}</span>
        </div>
      )}
      {cache && (
        <div className="row xs t2" style={{ marginTop: 2 }}>
          <span className={`dot ${(live?.cache?.state ?? cache) === 'warm' ? 'ok' : 'cold'}`} />
          cache {live?.cache?.state ?? cache}
          {live?.cache?.state === 'warm' && (
            <span className="t3">
              {' '}
              · goes cold in {fmtCache(live.cache.remainingMs)} (TTL {fmtTtl(live.cache.ttlSec)}
              {live.cache.estimated ? ', estimate' : ''})
            </span>
          )}
          {(live?.cache?.state ?? cache) === 'cold' && (
            <span className="t3"> · the next turn re-reads the context</span>
          )}
        </div>
      )}
      {live?.actions}
      {(!u?.available || !ctx) && reported.length === 0 && !u?.spend && !cache && (
        <div className="t3 xs" style={{ marginTop: 2 }}>
          {u?.unavailableReason ??
            `${PROVIDERS[provider].label} reports no usage or limits. Shown as n/a rather than estimated.`}
        </div>
      )}
      {u?.limitHit?.message && (
        <div className="out mono xs t2" style={{ whiteSpace: 'pre-wrap' }}>
          {u.limitHit.message}
        </div>
      )}
    </div>
  );
}

/** ag-usage: every provider's usage as each CLI reports it. The active session's provider leads, outlined. */
export function UsagePanel({
  activeProvider,
  sessionId,
  onClose,
  plan,
  cache,
  reread,
  onCompact,
  onHandoff,
}: {
  activeProvider: ProviderId;
  sessionId?: string;
  onClose: () => void;
  plan?: PlanProgress | undefined;
  cache?: CacheInfo | null;
  /** The cold-and-big warning is active: Compact is the suggested action. */
  reread?: { tokens: number } | null;
  onCompact?: (() => void) | undefined;
  onHandoff?: (() => void) | undefined;
}) {
  const { usage, settings, refresh } = useUsage();
  const { api, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const warn = settings?.usageWarnPct ?? 90;
  const newest = usage
    .map((u) => u.updatedAt)
    .sort()
    .pop();
  const order = [activeProvider, ...ORDER.filter((p) => p !== activeProvider)];
  const setWarn = async (on: boolean) => {
    try {
      await api.call('settings.set', { patch: { usageWarnPct: on ? 90 : 100 } });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  // The panel opens upward from the strip: never taller than the room above it.
  const ref = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number | undefined>();
  useLayoutEffect(() => {
    const fit = () => {
      const parent = ref.current?.parentElement;
      if (parent) setMaxH(Math.max(200, parent.getBoundingClientRect().top - 64));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div
      ref={ref}
      className="pop"
      style={{
        left: 0,
        right: 0,
        bottom: 'calc(100% + 8px)',
        padding: 'var(--s4)',
        gap: 'var(--s3)',
        maxHeight: maxH,
        overflowY: 'auto',
        // Opaque: the chat's own cards and hints sit right behind it.
        background: 'var(--us-bg)',
      }}
      data-testid="usage-panel"
    >
      <div className="row">
        <b>Usage across providers</b>
        <span className="t3 xs">as each CLI reports it{newest ? ` · updated ${fmtAgo(newest)}` : ''}</span>
        <span className="sp" />
        <button
          type="button"
          className="btn icon sm ghost"
          title="Refresh"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await refresh();
            } catch (e) {
              toast((e as Error).message, 'error');
            }
            setBusy(false);
          }}
        >
          <Icon name="refresh" size="s" />
        </button>
        <button type="button" className="btn icon sm ghost" title="Close" onClick={onClose}>
          <Icon name="cd" size="s" />
        </button>
      </div>
      {plan && (
        <div className="sb-plan" data-testid="plan-steps">
          <div className="row xs t3">
            <b className="t2">Plan</b>
            {plan.done}/{plan.total} done
          </div>
          <ol>
            {plan.entries.map((e, i) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: plan steps have no ids and are replaced as a whole
                key={i}
                className={e.status}
              >
                <span className="mk" aria-hidden="true">
                  {e.status === 'completed' ? '✓' : e.status === 'in_progress' ? '›' : '·'}
                </span>
                {e.status === 'in_progress' ? (e.activeForm ?? e.content) : e.content}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
          gap: 'var(--s3)',
        }}
      >
        {order.map((p) => (
          <ProviderCard
            key={p}
            provider={p}
            u={usage.find((x) => x.provider === p)}
            active={p === activeProvider}
            sessionId={sessionId}
            live={
              p === activeProvider
                ? {
                    cache: cache ?? null,
                    actions:
                      onCompact || onHandoff ? (
                        <div className="row" style={{ marginTop: 4 }}>
                          {onCompact && (
                            <button
                              type="button"
                              className={`btn sm${reread ? ' pri' : ''}`}
                              onClick={onCompact}
                            >
                              Compact
                            </button>
                          )}
                          {onHandoff && (
                            <button type="button" className="btn sm ghost" onClick={onHandoff}>
                              Plan a handoff…
                            </button>
                          )}
                        </div>
                      ) : null,
                  }
                : undefined
            }
          />
        ))}
      </div>
      <div className="row xs t2">
        <button
          type="button"
          className={`tog${warn < 100 ? ' on' : ''}`}
          aria-label="Warn me near a limit"
          aria-pressed={warn < 100}
          style={{ transform: 'scale(.85)', border: 0 }}
          onClick={() => setWarn(warn >= 100)}
        />
        Warn me at {warn}% of any window
        <span className="sp" />
        <span className="t3">{APP_NAME} reads these numbers from the CLIs; it never sees your tokens.</span>
      </div>
    </div>
  );
}
