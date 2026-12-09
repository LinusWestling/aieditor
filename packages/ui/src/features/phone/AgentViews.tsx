import {
  type AgentBackendInfo,
  type ApprovalMode,
  type ChatItem,
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type SessionSummary,
  type SpawnRequest,
  type ToolCall,
} from '@aieditor/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { Markdown } from '../../tabs/agent/timeline/Markdown.tsx';
import { MODES, stateDot, useSession, useSpawns, useUsage } from './data.ts';
import type { PhoneNav } from './PhoneMain.tsx';

/* ---------------- ph-sessions ---------------- */

export function SessionList({
  sessions,
  perms,
  nav,
}: {
  sessions: SessionSummary[];
  perms: PermissionRequest[];
  nav: PhoneNav;
}) {
  const waiting = new Set(perms.map((p) => p.sessionId));
  const byParent = useMemo(() => {
    const m = new Map<string | undefined, SessionSummary[]>();
    const ids = new Set(sessions.map((s) => s.id));
    for (const s of sessions) {
      const k = s.parentId && ids.has(s.parentId) ? s.parentId : undefined;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [sessions]);
  const rows: Array<[SessionSummary, number]> = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const s of byParent.get(parent) ?? []) {
      rows.push([s, depth]);
      walk(s.id, depth + 1);
    }
  };
  walk(undefined, 0);
  const title = (id: string) => sessions.find((s) => s.id === id)?.title ?? 'Session';
  const prov = (id: string): ProviderId => sessions.find((s) => s.id === id)?.provider ?? 'claude';

  return (
    <div className="pscroll" data-testid="ph-sessions">
      {perms.length > 0 && (
        <>
          <div className="cap" style={{ padding: 'var(--s2) var(--s4)' }}>
            Needs you
          </div>
          <div className="stack" style={{ padding: '0 var(--s3)', gap: 'var(--s2)' }}>
            {perms.map((p) => (
              <button
                type="button"
                key={p.id}
                className="tc ask"
                style={{ textAlign: 'left', width: '100%' }}
                onClick={() => nav.chat(p.sessionId)}
              >
                <div className="h">
                  <span className="dot wait" />
                  <Avatar provider={prov(p.sessionId)} size="s" />
                  <span className="ttl">{title(p.sessionId)}</span>
                </div>
                {p.detail.command ? (
                  <div className="cmd">{p.detail.command}</div>
                ) : (
                  <div className="bd sm t2">{p.title}</div>
                )}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="cap" style={{ padding: 'var(--s3) var(--s4) var(--s1)' }}>
        Sessions
      </div>
      {rows.map(([s, depth]) => {
        const w = waiting.has(s.id);
        return (
          <button
            type="button"
            key={s.id}
            className="prow"
            style={{ paddingLeft: 16 + Math.min(depth, 3) * 22 }}
            onClick={() => nav.chat(s.id)}
            data-testid="ph-session-row"
          >
            <span className={`dot ${stateDot(s.state, w)}`} />
            <Avatar provider={s.provider} />
            <div style={{ minWidth: 0 }}>
              <div className="tt ell">{s.title}</div>
              <div className="st ell" style={w ? { color: 'var(--ac-text)' } : undefined}>
                {w ? 'needs you' : (s.statusLine ?? s.state)}
                {s.backend === 'claude-native' ? ' · native' : ''}
              </div>
            </div>
            <Icon name="cr" size="s" />
          </button>
        );
      })}
      {!rows.length && (
        <div className="empty t3 sm" style={{ padding: 'var(--s6)' }}>
          No sessions yet. Start one with +.
        </div>
      )}
    </div>
  );
}

/* ---------------- chat (ph-chat, ph-approved, ph-chat-codex, ph-report, ph-native, ph-stale, ph-limit) ---------------- */

const KIND_ICON: Record<string, string> = {
  read: 'read',
  edit: 'edit',
  delete: 'trash',
  move: 'swap',
  search: 'search',
  execute: 'term',
  think: 'spark',
  fetch: 'globe',
  hub: 'hub',
  agent: 'agent',
  other: 'agent',
};
const KIND_LABEL: Record<string, string> = { execute: 'shell', other: 'tool' };

function ToolCard({ t, nav }: { t: ToolCall; nav: PhoneNav }) {
  const [open, setOpen] = useState(false);
  const add = t.changes?.reduce((a, c) => a + c.additions, 0) ?? 0;
  const del = t.changes?.reduce((a, c) => a + c.deletions, 0) ?? 0;
  const live = t.status === 'running';
  const failed = t.status === 'failed';
  const meta = t.changes?.length ? (
    <>
      <span className="acc">+{add}</span> <span className="bad-t">−{del}</span>
    </>
  ) : t.status === 'awaiting-permission' ? (
    <span className="acc">needs you</span>
  ) : t.status === 'failed' ? (
    <span className="bad-t">failed</span>
  ) : (
    ''
  );
  const canOpen = !!(t.output || t.changes?.length);
  return (
    <div className={`tc${live ? ' live' : ''}${failed ? ' bad' : ''}`}>
      <button
        type="button"
        className="h"
        style={{
          all: 'unset',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--s2)',
          width: '100%',
          cursor: canOpen ? 'pointer' : 'default',
          padding: 'inherit',
        }}
        onClick={() => canOpen && setOpen(!open)}
      >
        {live && <span className="dot run" />}
        <span className="kind">
          <Icon name={KIND_ICON[t.kind] ?? 'agent'} />
          {KIND_LABEL[t.kind] ?? (KIND_ICON[t.kind] ? t.kind : 'tool')}
        </span>
        <span className="ttl">{t.title}</span>
        <span className="sp" />
        <span className="meta">{meta}</span>
      </button>
      {open && t.output && (
        <div className="out" style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
          {t.output}
        </div>
      )}
      {open &&
        t.changes?.map((c) => (
          <button
            type="button"
            key={c.path}
            className="row sm btn ghost"
            style={{ margin: '0 var(--s2) var(--s2)' }}
            onClick={() => nav.diffFile(c.path)}
          >
            <Icon name="file" size="s" />
            <span className="mono ell">{c.path}</span>
            <span className="acc">+{c.additions}</span>
            <span className="bad-t">−{c.deletions}</span>
          </button>
        ))}
    </div>
  );
}

function Item({
  it,
  nav,
  providerOf,
}: {
  it: ChatItem;
  nav: PhoneNav;
  providerOf: (id: string) => ProviderId;
}) {
  switch (it.kind) {
    case 'user':
      return <div className="msg me">{it.text}</div>;
    case 'agent':
      return (
        <div className="msg">
          <Markdown text={it.text} />
        </div>
      );
    case 'thought':
      return (
        <div className="t3 xs" style={{ fontStyle: 'italic' }}>
          {it.text.slice(0, 280)}
        </div>
      );
    case 'tool':
      return <ToolCard t={it.toolCall} nav={nav} />;
    case 'plan':
      return (
        <div className="tc">
          <div className="h">
            <span className="kind">
              <Icon name="read" />
              plan
            </span>
            <span className="sp" />
            <span className="meta">
              {it.entries.filter((e) => e.status === 'completed').length}/{it.entries.length}
            </span>
          </div>
          <div className="bd stack sm" style={{ gap: 4 }}>
            {it.entries.map((e) => (
              <div key={e.content} className={e.status === 'completed' ? 't3' : ''}>
                {e.status === 'completed' ? '✓' : e.status === 'in_progress' ? '›' : '·'} {e.content}
              </div>
            ))}
          </div>
        </div>
      );
    case 'hub': {
      const report = it.direction === 'report';
      const p = providerOf(it.fromSessionId);
      return (
        <div
          className={`tc rep`}
          style={{
            ['--pc' as string]: `var(--p-${{ claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' }[p]})`,
          }}
        >
          <div className="h">
            <span className={`dot ${report ? 'done' : 'idle'}`} />
            <Avatar provider={p} size="s" />
            <span
              className="ttl"
              style={{ fontFamily: 'var(--font)', fontWeight: 600, color: 'var(--text)' }}
            >
              {report ? 'Report' : it.direction === 'task' ? 'Task' : 'Message'}
            </span>
            <span className="sp" />
            <span className="meta">
              {report ? 'from child' : it.direction === 'task' ? 'from parent' : 'hub'}
            </span>
          </div>
          <div className="bd stack" style={{ gap: 'var(--s3)' }}>
            <blockquote className="sm" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
              {it.text}
            </blockquote>
            {report && (
              <>
                <button type="button" className="btn lg block" onClick={() => nav.chat(it.fromSessionId)}>
                  Open that session
                </button>
                <div className="t3 xs">Merge a worktree from your computer.</div>
              </>
            )}
          </div>
        </div>
      );
    }
    case 'system':
      return (
        <div className={`tc ${it.level === 'error' ? 'bad' : it.level === 'warn' ? 'warn' : ''}`}>
          <div className="h">
            <span className="kind">
              <Icon name={it.level === 'info' ? 'help' : 'warn'} />
              {it.code ?? it.level}
            </span>
          </div>
          <div className="out" style={{ whiteSpace: 'pre-wrap' }}>
            {it.text}
          </div>
        </div>
      );
  }
}

function AskCard({ p }: { p: PermissionRequest }) {
  const { api, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const answer = async (optionId: string) => {
    setBusy(true);
    try {
      await api.call('permission.respond', { requestId: p.id, optionId });
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  const order = ['allow_once', 'allow_always', 'reject_once', 'reject_always'];
  const opts = [...p.options].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return (
    <div className="tc ask" data-testid="ph-ask">
      <div className="h">
        <span className="dot wait" />
        <span className="ttl">{p.title}</span>
        <span className="sp" />
        {p.kind === 'network' && (
          <span className="chip warn">
            <Icon name="globe" size="s" />
            network
          </span>
        )}
      </div>
      {p.detail.command && (
        <div className="cmd" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
          {p.detail.command}
        </div>
      )}
      {p.detail.url && <div className="cmd nop">{p.detail.url}</div>}
      {p.detail.paths?.length ? <div className="cmd nop">{p.detail.paths.join('\n')}</div> : null}
      <div className="bd stack" style={{ borderTop: 0, gap: 'var(--s2)' }}>
        {p.detail.cwd && <div className="t3 xs">in {p.detail.cwd.split('/').slice(-2).join('/')}</div>}
        {opts.map((o, i) => (
          <button
            type="button"
            key={o.id}
            disabled={busy}
            className={`btn lg block${o.kind.startsWith('reject') ? ' ghost' : i === 0 ? ' pri' : ''}`}
            onClick={() => answer(o.id)}
          >
            {o.kind === 'allow_once'
              ? 'Allow once'
              : o.kind === 'allow_always' && p.detail.command
                ? `Allow “${p.detail.command.split(/\s+/).slice(0, 2).join(' ')}” this session`
                : o.kind === 'reject_once'
                  ? 'Deny'
                  : o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** ph-stale: the push said "approval needed", but it was answered elsewhere already. */
function StaleCard() {
  return (
    <div className="card pad stack" style={{ gap: 6 }} data-testid="ph-stale">
      <div className="row">
        <span className="ck">
          <span className="ic ok">
            <Icon name="check" size="s" />
          </span>
        </span>
        <b className="sm">Already handled</b>
      </div>
      <div className="t2 sm">That request was answered on the computer or ended. Nothing to do here.</div>
    </div>
  );
}

function LimitCard({
  s,
  usage,
  onHandoff,
}: {
  s: SessionSummary;
  usage: ProviderUsage;
  onHandoff: (p: ProviderId) => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const at = usage.limitHit?.resetsAt ? new Date(usage.limitHit.resetsAt).getTime() : null;
  const left = at ? Math.max(0, at - now) : null;
  const hms = left === null ? '' : new Date(left).toISOString().slice(11, 19).replace(/^00:/, '');
  const others = (Object.keys(PROVIDERS) as ProviderId[]).filter((p) => p !== s.provider);
  return (
    <div className="tc bad" data-testid="ph-limit">
      <div className="h">
        <span className="dot err" />
        <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
          {PROVIDERS[s.provider].label} {left !== null ? `resets in ${hms}` : 'hit its limit'}
        </span>
      </div>
      <div className="bd stack" style={{ gap: 'var(--s2)' }}>
        <div className="t2 xs">
          Only if you choose: continue with another provider, which reads this chat via the hub. Nothing
          happens on its own.
        </div>
        {others.slice(0, 2).map((p, i) => (
          <button
            type="button"
            key={p}
            className={`btn lg block${i === 0 ? ' pri' : ''}`}
            onClick={() => onHandoff(p)}
          >
            <Avatar provider={p} size="s" />
            Hand off to {PROVIDERS[p].label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Chat({
  sessionId,
  staleReq,
  perms,
  sessions,
  nav,
}: {
  sessionId: string;
  staleReq: string | null;
  perms: PermissionRequest[];
  sessions: SessionSummary[];
  nav: PhoneNav;
}) {
  const { api, toast } = useApp();
  const { summary: s, items, error } = useSession(sessionId);
  const usage = useUsage();
  const spawns = useSpawns().filter((x) => x.parentSessionId === sessionId);
  const agents = useRpc('agents.list', {});
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<'mode' | 'yolo' | 'usage' | null>(null);
  const [spawnOpen, setSpawnOpen] = useState(true);
  const streamRef = useRef<HTMLDivElement>(null);
  const mine = perms.filter((p) => p.sessionId === sessionId);
  const stale = !!staleReq && !perms.some((p) => p.id === staleReq);
  const u = s
    ? (usage.find((x) => x.provider === s.provider && x.backend === s.backend) ??
      usage.find((x) => x.provider === s?.provider))
    : undefined;
  const limited = !!u?.limitHit;
  const native = s?.backend === 'claude-native';
  const info = agents.data?.find((a) => a.backend === s?.backend);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to the end when items or prompts change
  useEffect(() => {
    const el = streamRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, mine.length]);

  if (error) return <div className="pcenter t2 sm">{error.message}</div>;
  if (!s) return <div className="pcenter t3 sm">Loading…</div>;
  const providerOf = (id: string) => sessions.find((x) => x.id === id)?.provider ?? s.provider;
  const parent = s.parentId ? sessions.find((x) => x.id === s.parentId) : undefined;
  const yolo = s.mode === 'yolo';

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    try {
      await api.call('session.prompt', { sessionId, text: t });
    } catch (e) {
      setText(t);
      toast((e as Error).message, 'error');
    }
  };
  const setMode = async (mode: ApprovalMode, confirmYolo?: boolean) => {
    try {
      await api.call('session.setMode', { sessionId, mode, ...(confirmYolo ? { confirmYolo } : {}) });
      setSheet(null);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const handoff = async (provider: ProviderId) => {
    try {
      const n = await api.call('hub.handoff', { sessionId, provider });
      nav.chat(n.id);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <Avatar provider={s.provider} size="l" />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="ttl">{s.title}</div>
          <div className="t3 xs ell">
            {native
              ? 'native · terminal on desktop'
              : parent
                ? `child of ${parent.title}`
                : `${PROVIDERS[s.provider].label} · ${s.statusLine ?? s.state}${yolo ? ' · no prompts' : ''}`}
            {s.worktreePath.includes('/wt/') || s.worktreePath.includes('.worktrees') ? ' · worktree' : ''}
          </div>
        </div>
        {yolo && (
          <span className="yolo-tag" title="Yolo: this session runs without approval prompts">
            <Icon name="bolt" />
            YOLO
          </span>
        )}
      </div>
      <div className="pbody">
        <div className="pstream scroll fade-top" ref={streamRef} data-testid="ph-chat">
          {items.map((it) => (
            <Item key={it.id} it={it} nav={nav} providerOf={providerOf} />
          ))}
          {stale && <StaleCard />}
          {mine.map((p) => (
            <AskCard key={p.id} p={p} />
          ))}
          {limited && u && <LimitCard s={s} usage={u} onHandoff={handoff} />}
          {native && (
            <div className="t3 xs" style={{ textAlign: 'center' }}>
              Native session: prompts and approvals you send here are typed into the desktop terminal for you.
            </div>
          )}
          {spawns.length > 0 && !spawnOpen && (
            <button type="button" className="btn lg block" onClick={() => setSpawnOpen(true)}>
              <span className="dot wait" />
              Review spawn request
            </button>
          )}
        </div>
      </div>
      <UsageStrip s={s} u={u} limited={limited} onOpen={() => setSheet('usage')} />
      <div className="pcmp">
        <button
          type="button"
          className={`pmode${yolo ? ' yolo' : ''}`}
          title="Approval mode"
          onClick={() => setSheet('mode')}
          data-testid="ph-mode-chip"
        >
          <Icon name={MODES[s.mode][0]} size="s" />
          {MODES[s.mode][3]}
        </button>
        <textarea
          rows={1}
          value={text}
          disabled={limited}
          placeholder={`Message ${PROVIDERS[s.provider].label}…`}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          className={`send${text.trim() && !limited ? '' : ' off'}`}
          style={{ border: 0 }}
          onClick={send}
          aria-label="Send"
        >
          <Icon name="send" size="s" />
        </button>
      </div>
      {sheet === 'mode' && (
        <ModeSheet
          s={s}
          info={info}
          onPick={(m) => (m === 'yolo' ? setSheet('yolo') : setMode(m))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'yolo' && (
        <YoloSheet s={s} onConfirm={() => setMode('yolo', true)} onCancel={() => setSheet('mode')} />
      )}
      {sheet === 'usage' && <UsageSheet usage={usage} current={u} onClose={() => setSheet(null)} />}
      {spawnOpen && spawns[0] && <SpawnSheet r={spawns[0]} onClose={() => setSpawnOpen(false)} />}
    </>
  );
}

/* ---------------- usage strip + sheet (ph-usage) ---------------- */

function UsageStrip({
  s,
  u,
  limited,
  onOpen,
}: {
  s: SessionSummary;
  u?: ProviderUsage;
  limited: boolean;
  onOpen: () => void;
}) {
  const w = u?.windows.find((x) => x.id === 'session') ?? u?.windows[0];
  const pct = w?.usedPct;
  const ctx = u?.context ? `${Math.round(u.context.usedTokens / 1000)}k` : null;
  return (
    <button
      type="button"
      className={`pus${s.mode === 'yolo' ? ' yolo' : ''}`}
      onClick={onOpen}
      data-testid="ph-usage-strip"
    >
      <span className={`dot ${limited ? 'err' : stateDot(s.state, false)}`} />
      <b>{limited ? 'Paused' : s.state}</b>
      <span className="div" />
      <Avatar provider={s.provider} size="s" />
      <b className={limited ? 'bad-t' : ''}>
        {pct === null || pct === undefined ? 'n/a' : `${Math.round(pct)}%`}
      </b>
      {ctx && (
        <>
          <span className="div" />
          <span className="t2">{ctx}</span>
        </>
      )}
      {u?.cache && (
        <>
          <span className="div" />
          <span className={`dot ${u.cache === 'warm' ? 'ok' : 'cold'}`} />
          <span className="t2">{u.cache}</span>
        </>
      )}
      <span className="sp" />
      <Icon name="cu" size="s" />
    </button>
  );
}

function ProvUsage({ u, compact }: { u: ProviderUsage; compact?: boolean }) {
  if (u.spend)
    return (
      <div className="mline">
        <span>month</span>
        <span className="meter na" />
        <b>{u.spend.month !== undefined ? `${u.spend.currency}${u.spend.month.toFixed(2)}` : 'n/a'}</b>
        <span className="rs">
          {u.spend.today !== undefined ? `${u.spend.currency}${u.spend.today.toFixed(2)} today` : ''}
        </span>
      </div>
    );
  const ws = u.available ? u.windows.slice(0, compact ? 1 : 2) : [];
  if (!ws.length)
    return (
      <div className="mline">
        <span>limits</span>
        <span className="meter na" />
        <b className="t3">n/a</b>
        <span className="rs">not reported</span>
      </div>
    );
  return (
    <>
      {ws.map((w) => (
        <div className="mline" key={w.id}>
          <span>{w.label}</span>
          <span
            className={`meter ${w.usedPct === null ? 'na' : w.usedPct >= 90 ? 'warn' : 'p'}`}
            style={{ ['--v' as string]: `${w.usedPct ?? 0}%` }}
          />
          <b className={w.usedPct === null ? 't3' : ''}>
            {w.usedPct === null ? 'n/a' : `${Math.round(w.usedPct)}%`}
          </b>
          <span className="rs">
            {w.resetsAt
              ? `↻ ${new Date(w.resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : ''}
          </span>
        </div>
      ))}
    </>
  );
}

export function ProviderRows({ usage, compact }: { usage: ProviderUsage[]; compact?: boolean }) {
  return (
    <>
      {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => {
        const u = usage.find((x) => x.provider === p);
        return (
          <div key={p} className="row" style={{ padding: '6px 0', alignItems: 'flex-start' }}>
            <Avatar provider={p} size="l" />
            <div className="grow stack" style={{ gap: 3, minWidth: 0 }}>
              <div className="row">
                <b className="sm">{PROVIDERS[p].label}</b>
                <span className="t3 xs ell">{u?.login.plan ?? ''}</span>
              </div>
              {u ? (
                <ProvUsage u={u} compact={compact} />
              ) : (
                <div className="mline">
                  <span>limits</span>
                  <span className="meter na" />
                  <b className="t3">n/a</b>
                  <span className="rs">not reported</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

function Sheet({
  children,
  onClose,
  gap = 'var(--s3)',
  testid,
}: {
  children: ReactNode;
  onClose: () => void;
  gap?: string;
  testid?: string;
}) {
  return (
    <>
      <div className="veil" style={{ backdropFilter: 'none' }} onClick={onClose} aria-hidden />
      <div className="sheet" style={{ gap }} data-testid={testid}>
        {children}
      </div>
    </>
  );
}

function UsageSheet({
  usage,
  current,
  onClose,
}: {
  usage: ProviderUsage[];
  current?: ProviderUsage;
  onClose: () => void;
}) {
  const upd =
    usage
      .map((u) => u.updatedAt)
      .sort()
      .pop() ?? '';
  return (
    <Sheet onClose={onClose} gap="var(--s2)" testid="ph-usage">
      <div className="row">
        <b className="lg">Usage</b>
        {upd && (
          <span className="t3 xs">
            updated {Math.max(0, Math.round((Date.now() - new Date(upd).getTime()) / 1000))} s ago
          </span>
        )}
      </div>
      {current?.context && (
        <div className="row xs t2" style={{ padding: '0 var(--s1)' }}>
          {current.cache && <span className={`dot ${current.cache === 'warm' ? 'ok' : 'cold'}`} />}
          {current.cache ? `cache ${current.cache} · ` : ''}
          <b>{Math.round(current.context.usedTokens / 1000)}k</b>
          {current.context.limitTokens
            ? ` of ${Math.round(current.context.limitTokens / 1000)}k context`
            : ' context'}
        </div>
      )}
      <ProviderRows usage={usage} />
    </Sheet>
  );
}

/* ---------------- ph-mode, ph-yolo-confirm ---------------- */

function ModeSheet({
  s,
  info,
  onPick,
  onClose,
}: {
  s: SessionSummary;
  info?: AgentBackendInfo;
  onPick: (m: ApprovalMode) => void;
  onClose: () => void;
}) {
  const label = PROVIDERS[s.provider].label;
  return (
    <Sheet onClose={onClose} gap="2px" testid="ph-mode">
      <div className="row" style={{ padding: '0 var(--s1) var(--s2)' }}>
        <b className="lg">Approval mode</b>
        <span className="t3 xs">this session · {label}</span>
      </div>
      {(Object.keys(MODES) as ApprovalMode[]).map((k) => {
        const map = info?.modes.find((m) => m.mode === k);
        const off = !!map && map.native === null;
        return (
          <button
            type="button"
            key={k}
            disabled={off}
            className={`mi${k === s.mode ? ' on' : ''}${k === 'yolo' ? ' yolo' : ''}${off ? ' off' : ''}`}
            style={{ padding: 'var(--s3) var(--s2)', width: '100%', background: 'none' }}
            onClick={() => k !== s.mode && onPick(k)}
          >
            <Icon name={MODES[k][0]} size="s" />
            <div>
              <b className="sm">{MODES[k][1]}</b>
              <div className="t3 xs">
                {off ? (map?.note ?? `${label} has no ${MODES[k][1].toLowerCase()} mode`) : MODES[k][2]}
              </div>
            </div>
            <span className="m">
              {k === s.mode && (
                <span className="acc">
                  <Icon name="check" size="s" />
                </span>
              )}
            </span>
          </button>
        );
      })}
      <div className="t3 xs" style={{ padding: 'var(--s2) var(--s1) 0' }}>
        Default for new sessions is set on your computer, in Settings → Approvals.
      </div>
    </Sheet>
  );
}

function YoloSheet({
  s,
  onConfirm,
  onCancel,
}: {
  s: SessionSummary;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const label = PROVIDERS[s.provider].label;
  return (
    <Sheet onClose={onCancel} testid="ph-yolo-confirm">
      <div className="row">
        <div className="glyph bad" style={{ width: 40, height: 40, borderRadius: 12 }}>
          <Icon name="bolt" />
        </div>
        <b className="lg">Turn on Yolo?</b>
      </div>
      <div className="t2 sm">
        {label} will edit, run commands and use the network <b>without asking</b>. You’ll get no approval
        requests for “{s.title}”.
      </div>
      <div className="stack t2 xs" style={{ gap: 6 }}>
        <div className="row">
          <Icon name="undo" size="s" />
          Edits stay revertible on the desktop
        </div>
        <div className="row">
          <span className="bad-t">
            <Icon name="warn" size="s" />
          </span>
          Commands can’t be undone
        </div>
        <div className="row">
          <Icon name="hub" size="s" />
          Children don’t inherit it
        </div>
      </div>
      <button
        type="button"
        className="btn lg block danger fillb"
        onClick={onConfirm}
        data-testid="ph-yolo-on"
      >
        <Icon name="bolt" size="s" />
        Turn on Yolo
      </button>
      <button type="button" className="btn lg block ghost" onClick={onCancel}>
        Cancel
      </button>
    </Sheet>
  );
}

/* ---------------- ph-spawn ---------------- */

function SpawnSheet({ r, onClose }: { r: SpawnRequest; onClose: () => void }) {
  const { api, toast } = useApp();
  const [task, setTask] = useState(r.task);
  const answer = async (approve: boolean) => {
    try {
      await api.call('hub.spawn.respond', {
        requestId: r.id,
        approve,
        ...(approve && task !== r.task ? { task } : {}),
      });
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Sheet onClose={onClose} testid="ph-spawn">
      <div className="row">
        <span className="dot wait" />
        <b className="lg">{r.title || 'Start a session?'}</b>
      </div>
      <div className="row">
        <span className="pill" style={{ height: 30 }}>
          <Avatar provider={r.provider} size="s" />
          {PROVIDERS[r.provider].label}
        </span>
        {r.model && (
          <span className="pill" style={{ height: 30 }}>
            <span className="mono xs">{r.model}</span>
          </span>
        )}
      </div>
      <label className="in ta sm" style={{ minHeight: 90 }}>
        <textarea
          value={task}
          onChange={(e) => setTask(e.target.value)}
          style={{ all: 'unset', width: '100%', minHeight: 80, whiteSpace: 'pre-wrap' }}
        />
      </label>
      <div className="row sm">
        <span className={`chk${r.worktree === 'new' ? ' on' : ''}`} />
        Own worktree
      </div>
      {r.reason && <div className="t3 xs">{r.reason}</div>}
      <button type="button" className="btn pri lg block" onClick={() => answer(true)}>
        Start session
      </button>
      <button type="button" className="btn lg block" onClick={() => answer(false)}>
        Deny
      </button>
    </Sheet>
  );
}

/* ---------------- ph-new ---------------- */

export function NewSession({ nav, initialPrompt }: { nav: PhoneNav; initialPrompt?: string }) {
  const { api, repo, toast } = useApp();
  const agents = useRpc('agents.list', {});
  const usage = useUsage();
  // Every provider stays pickable: the daemon says why a start fails (not installed, signed out).
  const providers = Object.keys(PROVIDERS) as ProviderId[];
  const [prov, setProv] = useState<ProviderId | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [wt, setWt] = useState(true);
  const [busy, setBusy] = useState(false);
  const pick = prov ?? providers[0] ?? 'claude';
  const sub = (p: ProviderId) => {
    const a =
      agents.data?.find((x) => x.provider === p && x.installed) ?? agents.data?.find((x) => x.provider === p);
    const u = usage.find((x) => x.provider === p);
    const w = u?.windows[0];
    if (a?.backend === 'claude-native') return 'native';
    if (w?.usedPct != null) return `${Math.round(w.usedPct)}% used`;
    if (a?.mock) return 'mock';
    if (a && !a.installed) return 'not found on this computer';
    return a?.login.method === 'api-key' ? 'API key' : (a?.login.plan ?? (a ? 'signed in' : ''));
  };
  const start = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const s = await api.call('session.create', {
        repoId: repo.id,
        provider: pick,
        worktree: wt ? 'new' : 'main',
        ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      });
      nav.chat(s.id, true);
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="ttl grow">New session</div>
      </div>
      <div className="pbody">
        <div className="pscroll pad" data-testid="ph-new">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s2)' }}>
            {providers.map((p) => (
              <button
                type="button"
                key={p}
                className={`opt${pick === p ? ' on' : ''}`}
                style={{ alignItems: 'center', padding: 'var(--s3)' }}
                onClick={() => setProv(p)}
              >
                <Avatar provider={p} size="l" />
                <div style={{ minWidth: 0 }}>
                  <b className="sm">{PROVIDERS[p].label}</b>
                  <div className="t3 xs ell">{sub(p)}</div>
                </div>
              </button>
            ))}
          </div>
          <label className="in ta" style={{ minHeight: 110, alignItems: 'flex-start' }}>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="What should it do?"
              style={{ all: 'unset', width: '100%', minHeight: 100, whiteSpace: 'pre-wrap' }}
            />
          </label>
          <button
            type="button"
            className="row sm"
            style={{ all: 'unset', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}
            onClick={() => setWt(!wt)}
          >
            <span className={`chk${wt ? ' on' : ''}`} />
            Own worktree
          </button>
          <span className="sp" />
          <button type="button" className="btn pri lg block" disabled={busy || !repo} onClick={start}>
            Start session
          </button>
        </div>
      </div>
    </>
  );
}
