import {
  type AgentBackendInfo,
  type ApprovalMode,
  type BackendId,
  type ChatItem,
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  resolveDefaultMode,
  type SessionSummary,
  type SpawnRequest,
  type ToolCall,
} from '@aieditor/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { groupArchived } from '../../tabs/agent/archive.ts';
import { draftProvider } from '../../tabs/agent/DraftChat.tsx';
import { SpawnCards } from '../../tabs/agent/hub/SpawnCard.tsx';
import { NativeAsk, useAttention } from '../../tabs/agent/native/NativeAttention.tsx';
import { childKind } from '../../tabs/agent/sidebar.ts';
import { ChatImages } from '../../tabs/agent/timeline/ChatImages.tsx';
import { orderItems, type UserItem } from '../../tabs/agent/timeline/group.ts';
import { Markdown } from '../../tabs/agent/timeline/Markdown.tsx';
import { UserMessageText } from '../../tabs/agent/timeline/UserMessageText.tsx';
import { useAgents, useModels } from '../../tabs/agent/useSessions.ts';
import { MODES, stateDot, useSession, useSettings, useSpawns, useUsage } from './data.ts';
import { backendsFor, initialEffort, modelChoices, orderWindows, pickBackend, resetLabel } from './launch.ts';
import type { PhoneNav } from './PhoneMain.tsx';

/* ---------------- ph-sessions ---------------- */

/** Depth-first rows of a session forest; a session whose parent is not in the list is a root. */
function treeRows(list: SessionSummary[]): Array<[SessionSummary, number]> {
  const m = new Map<string | undefined, SessionSummary[]>();
  const ids = new Set(list.map((s) => s.id));
  for (const s of list) {
    const k = s.parentId && ids.has(s.parentId) ? s.parentId : undefined;
    m.set(k, [...(m.get(k) ?? []), s]);
  }
  const rows: Array<[SessionSummary, number]> = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const s of m.get(parent) ?? []) {
      rows.push([s, depth]);
      walk(s.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return rows;
}

export function SessionList({
  sessions,
  perms,
  spawns,
  nav,
}: {
  sessions: SessionSummary[];
  perms: PermissionRequest[];
  spawns: SpawnRequest[];
  nav: PhoneNav;
}) {
  const asking = spawns.filter((r) => r.state !== 'queued');
  const waiting = new Set([...perms.map((p) => p.sessionId), ...asking.map((r) => r.parentSessionId)]);
  // Archived sessions (the hub puts finished children and sub-agents away) stay out of the tree.
  const { rows, archRows } = useMemo(() => {
    const { active, archived } = groupArchived(sessions);
    return { rows: treeRows(active), archRows: treeRows(archived) };
  }, [sessions]);
  const [showArch, setShowArch] = useState(false);
  const title = (id: string) => sessions.find((s) => s.id === id)?.title ?? 'Session';
  const prov = (id: string): ProviderId => sessions.find((s) => s.id === id)?.provider ?? 'claude';

  return (
    <div className="pscroll" data-testid="ph-sessions">
      {perms.length + asking.length > 0 && (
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
            {asking.map((r) => (
              <button
                type="button"
                key={r.id}
                className="tc ask"
                style={{ textAlign: 'left', width: '100%' }}
                onClick={() => nav.chat(r.parentSessionId)}
              >
                <div className="h">
                  <span className="dot wait" />
                  <Avatar provider={prov(r.parentSessionId)} size="s" />
                  <span className="ttl">{title(r.parentSessionId)}</span>
                </div>
                <div className="bd sm t2">
                  Wants to start a {PROVIDERS[r.provider].label} session: {r.title}
                </div>
              </button>
            ))}
          </div>
        </>
      )}
      <UsageRow />
      <div className="cap" style={{ padding: 'var(--s3) var(--s4) var(--s1)' }}>
        Sessions
      </div>
      {[...rows, ...(showArch ? archRows : [])].map(([s, depth]) => {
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
                {s.parentId && (
                  <span className={`sx-kind ${childKind(s)}`} style={{ marginRight: 6 }}>
                    {childKind(s)}
                  </span>
                )}
                {w ? 'needs you' : (s.statusLine ?? s.state)}
                {s.backend === 'claude-native' ? ' · native' : ''}
              </div>
            </div>
            <Icon name="cr" size="s" />
          </button>
        );
      })}
      {archRows.length > 0 && (
        <button
          type="button"
          className="btn ghost sm"
          style={{ margin: 'var(--s2) var(--s4)' }}
          onClick={() => setShowArch(!showArch)}
          data-testid="ph-archived"
        >
          <Icon name={showArch ? 'cu' : 'cd'} size="s" />
          {showArch ? 'Hide archived' : `Archived (${archRows.length})`}
        </button>
      )}
      {!rows.length && !archRows.length && (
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
  // An edit waiting for approval is not applied yet: say so instead of showing it as a change.
  const meta =
    t.status === 'awaiting-permission' ? (
      <span className="acc">needs you</span>
    ) : t.changes?.length ? (
      <>
        <span className="acc">+{add}</span> <span className="bad-t">−{del}</span>
      </>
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

/** A user message; queued or not-sent ones (sent while the agent was busy) say so, as on the desktop. */
function UserMsg({ it, sessionId }: { it: UserItem; sessionId: string }) {
  const { api, toast } = useApp();
  const unsent = (action: 'send' | 'discard') =>
    api
      .call('session.unsent', { sessionId, itemId: it.id, action })
      .catch((e: Error) => toast(e.message, 'error'));
  const d = it.delivery;
  return (
    <>
      {it.images?.length ? (
        <div style={{ alignSelf: 'flex-end' }}>
          <ChatImages sessionId={sessionId} images={it.images} />
        </div>
      ) : null}
      <div className="msg me" style={d === 'queued' || d === 'not-sent' ? { opacity: 0.7 } : undefined}>
        <UserMessageText text={it.text} />
      </div>
      {d === 'queued' && (
        <div className="t3 xs row" style={{ alignSelf: 'flex-end', gap: 4 }} data-testid="ph-queued">
          <Icon name="clock" size="s" />
          Queued · sent when the step ends
        </div>
      )}
      {d === 'unconfirmed' && (
        <div className="xs warn-t" style={{ alignSelf: 'flex-end' }}>
          Delivery unconfirmed
        </div>
      )}
      {d === 'not-sent' && (
        <div className="xs row" style={{ alignSelf: 'flex-end', gap: 6 }} data-testid="ph-not-sent">
          <span className="warn-t">Not sent</span>
          <button type="button" className="btn sm" onClick={() => unsent('send')}>
            Send now
          </button>
          <button type="button" className="btn sm ghost" onClick={() => unsent('discard')}>
            Discard
          </button>
        </div>
      )}
    </>
  );
}

function Item({
  it,
  nav,
  providerOf,
  sessionId,
}: {
  it: ChatItem;
  nav: PhoneNav;
  providerOf: (id: string) => ProviderId;
  sessionId: string;
}) {
  switch (it.kind) {
    case 'user':
      return <UserMsg it={it} sessionId={sessionId} />;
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
              {it.code === 'claude-side-answer' ? 'Side answer' : (it.code ?? it.level)}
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
  const attention = useAttention(sessionId);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<'mode' | 'yolo' | 'usage' | null>(null);
  // Same order as the desktop: queued / not-sent messages after the live turn, discarded hidden.
  const { main, pending } = useMemo(() => orderItems(items), [items]);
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
  }, [items.length, mine.length, spawns.length, !!attention?.dialog]);

  if (error) return <div className="pcenter t2 sm">{error.message}</div>;
  if (!s) return <div className="pcenter t3 sm">Loading…</div>;
  const providerOf = (id: string) => sessions.find((x) => x.id === id)?.provider ?? s.provider;
  const parent = s.parentId ? sessions.find((x) => x.id === s.parentId) : undefined;
  const yolo = s.mode === 'yolo';
  const busy = s.state === 'running' || s.state === 'waiting' || s.state === 'starting';
  const stop = () => api.call('session.cancel', { sessionId }).catch((e: Error) => toast(e.message, 'error'));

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
          {[...main, ...pending].map((it) => (
            <Item key={it.id} it={it} nav={nav} providerOf={providerOf} sessionId={sessionId} />
          ))}
          {stale && <StaleCard />}
          {mine.map((p) => (
            <AskCard key={p.id} p={p} />
          ))}
          {spawns.length > 0 && <SpawnCards requests={spawns} phone />}
          {native && <NativeAsk attention={attention} onTerminal={() => {}} onCancelQueued={stop} />}
          {limited && u && <LimitCard s={s} usage={u} onHandoff={handoff} />}
          {native && (
            <div className="t3 xs" style={{ textAlign: 'center' }}>
              Native session: prompts and approvals you send here are typed into the desktop terminal for you.
            </div>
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
          placeholder={
            native ? 'Message Claude… /btw for a side question' : `Message ${PROVIDERS[s.provider].label}…`
          }
          onChange={(e) => setText(e.target.value)}
        />
        {busy && !text.trim() ? (
          // Nothing typed while it works: the button stops the turn (one Esc for a native session).
          <button
            type="button"
            className="send"
            style={{ border: 0 }}
            onClick={stop}
            aria-label="Stop"
            data-testid="ph-stop"
          >
            <Icon name="stop" size="s" />
          </button>
        ) : (
          <button
            type="button"
            className={`send${text.trim() && !limited ? '' : ' off'}`}
            style={{ border: 0 }}
            onClick={send}
            aria-label="Send"
          >
            <Icon name="send" size="s" />
          </button>
        )}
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

function ProvUsage({ u }: { u: ProviderUsage }) {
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
  const ws = u.available ? orderWindows(u.windows) : [];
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
          <span className="rs">{resetLabel(w.resetsAt)}</span>
        </div>
      ))}
    </>
  );
}

/** Collapsible 5-hour and weekly limits on the sessions home, so they are one tap away without a chat. */
function UsageRow() {
  const usage = useUsage();
  const [open, setOpen] = useState(false);
  const shown = usage.filter((u) => u.available && u.windows.length);
  const top = (u: ProviderUsage) => orderWindows(u.windows).find((w) => w.usedPct !== null);
  return (
    <div className="stack" style={{ padding: '0 var(--s3)' }} data-testid="ph-usage-row">
      <button
        type="button"
        className="row sm"
        style={{
          all: 'unset',
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          cursor: 'pointer',
          padding: 'var(--s2) var(--s1)',
        }}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="bolt" size="s" />
        <span className="t2">Usage</span>
        <span className="sp" />
        {!open &&
          shown.map((u) => {
            const w = top(u);
            return w ? (
              <span key={`${u.provider}:${u.backend}`} className="t3 xs">
                {PROVIDERS[u.provider].label.split(' ')[0]} {Math.round(w.usedPct ?? 0)}%
              </span>
            ) : null;
          })}
        <Icon name={open ? 'cu' : 'cd'} size="s" />
      </button>
      {open && <ProviderRows usage={usage} />}
    </div>
  );
}

export function ProviderRows({ usage }: { usage: ProviderUsage[] }) {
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
                <ProvUsage u={u} />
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
          Sub-sessions it starts run in Yolo too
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

/* ---------------- ph-new ---------------- */

export function NewSession({ nav, initialPrompt }: { nav: PhoneNav; initialPrompt?: string }) {
  const { api, repo, toast } = useApp();
  const { agents, byBackend } = useAgents();
  const usage = useUsage();
  const settings = useSettings();
  // Every provider stays pickable: the daemon says why a start fails (not installed, signed out).
  const providers = Object.keys(PROVIDERS) as ProviderId[];
  const [prov, setProv] = useState<ProviderId | null>(null);
  const [be, setBe] = useState<BackendId | null>(null);
  const [mdl, setMdl] = useState<string | null>(null);
  const [eff, setEff] = useState<string | null>(null);
  const [md, setMd] = useState<ApprovalMode | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt ?? '');
  const [wt, setWt] = useState(true);
  const [busy, setBusy] = useState(false);
  // Settings → Agents on the computer: default harness, its default model and effort.
  const pick =
    prov ??
    (agents ? draftProvider(agents, settings?.defaultProvider) : (settings?.defaultProvider ?? 'claude'));
  const backends = backendsFor(pick, agents);
  const backend = pickBackend(pick, agents, be);
  const info = backend ? byBackend.get(backend) : undefined;
  const models = useModels(info);
  const model = mdl ?? settings?.defaultModels[pick] ?? '';
  const efforts = info?.efforts?.length ? info.efforts : undefined;
  const effort = efforts
    ? eff !== null && efforts.includes(eff)
      ? eff
      : initialEffort(efforts, settings?.defaultEfforts[pick])
    : '';
  // Permission mode: the user's pick, else the computer's default for this backend (Settings → Approvals).
  // A mode the harness does not have (its `native` is null) can't be picked.
  const modeOff = (m: ApprovalMode) => info?.modes.find((x) => x.mode === m)?.native === null;
  const defMode: ApprovalMode = settings && backend ? resolveDefaultMode(settings, backend) : 'ask';
  const mode: ApprovalMode = md && !modeOff(md) ? md : modeOff(defMode) ? 'ask' : defMode;
  const choose = (p: ProviderId) => {
    setProv(p);
    setBe(null);
    setMdl(null);
    setEff(null);
  };
  const sub = (p: ProviderId) => {
    const a = agents?.find((x) => x.provider === p && x.installed) ?? agents?.find((x) => x.provider === p);
    const u = usage.find((x) => x.provider === p);
    const w = u?.windows[0];
    if (a?.backend === 'claude-native') return 'native';
    if (w?.usedPct != null) return `${Math.round(w.usedPct)}% used`;
    if (a?.mock) return 'mock';
    if (a && !a.installed) return 'not found on this computer';
    return a?.login.method === 'api-key' ? 'API key' : (a?.login.plan ?? (a ? 'signed in' : ''));
  };
  const backendLine = (b: BackendId) => {
    const a = byBackend.get(b);
    if (!a) return 'checking…';
    if (!a.installed) return 'not installed';
    if (a.login.status === 'signed-out' || a.login.status === 'expired') return 'not signed in';
    return a.mock ? 'mock' : (a.login.plan ?? (a.login.method === 'api-key' ? 'API key' : 'signed in'));
  };
  const start = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const s = await api.call('session.create', {
        repoId: repo.id,
        provider: pick,
        ...(backend ? { backend } : {}),
        worktree: wt ? 'new' : 'main',
        mode,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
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
                onClick={() => choose(p)}
              >
                <Avatar provider={p} size="l" />
                <div style={{ minWidth: 0 }}>
                  <b className="sm">{PROVIDERS[p].label}</b>
                  <div className="t3 xs ell">{sub(p)}</div>
                </div>
              </button>
            ))}
          </div>
          {backends.length > 1 && (
            <div className="stack" style={{ gap: 'var(--s2)' }} data-testid="ph-new-backend">
              <div className="cap">Harness</div>
              {backends.map((b) => (
                <button
                  type="button"
                  key={b}
                  className={`opt${backend === b ? ' on' : ''}`}
                  style={{ alignItems: 'center', padding: 'var(--s2) var(--s3)' }}
                  onClick={() => {
                    setBe(b);
                    setMdl(null);
                    setEff(null);
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <b className="sm">
                      {b === 'claude-native' ? 'Native' : b === 'claude-acp' ? 'ACP' : b.replace(/-acp$/, '')}
                    </b>
                    <div className="t3 xs ell">{backendLine(b)}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="stack" style={{ gap: 'var(--s2)' }}>
            <div className="cap">Model</div>
            <label className="in">
              <select
                aria-label="Model"
                data-testid="ph-new-model"
                value={model}
                onChange={(e) => setMdl(e.target.value)}
                style={{ all: 'unset', width: '100%' }}
              >
                {modelChoices(models, model).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <Icon name="cd" size="s" />
            </label>
          </div>
          {efforts && (
            <div className="stack" style={{ gap: 'var(--s2)' }}>
              <div className="cap">Effort{info?.effortsUnverified ? ' (unverified list)' : ''}</div>
              <label className="in">
                <select
                  aria-label="Effort"
                  data-testid="ph-new-effort"
                  value={effort}
                  onChange={(e) => setEff(e.target.value)}
                  style={{ all: 'unset', width: '100%' }}
                >
                  <option value="">
                    {info?.defaultEffort ? `Default (${info.defaultEffort})` : 'CLI default'}
                  </option>
                  {efforts.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
                <Icon name="cd" size="s" />
              </label>
            </div>
          )}
          <label className="in ta" style={{ minHeight: 110, alignItems: 'flex-start' }}>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="What should it do?"
              style={{ all: 'unset', width: '100%', minHeight: 100, whiteSpace: 'pre-wrap' }}
            />
          </label>
          <div className="stack" style={{ gap: 'var(--s2)' }} data-testid="ph-new-mode">
            <div className="cap">Permissions</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s2)' }}>
              {(Object.keys(MODES) as ApprovalMode[]).map((k) => (
                <button
                  type="button"
                  key={k}
                  disabled={modeOff(k)}
                  aria-pressed={mode === k}
                  className={`opt${mode === k ? ' on' : ''}`}
                  style={{ alignItems: 'center', padding: 'var(--s2) var(--s3)' }}
                  onClick={() => setMd(k)}
                >
                  <span className={k === 'yolo' ? 'bad-t' : undefined}>
                    <Icon name={MODES[k][0]} size="s" />
                  </span>
                  <b className="sm">{MODES[k][1]}</b>
                </button>
              ))}
            </div>
            <div className={`xs ${mode === 'yolo' ? 'bad-t' : 't3'}`}>
              {MODES[mode][2]}
              {mode === 'yolo' ? '. Commands can’t be undone; sub-sessions it starts run in Yolo too.' : ''}
              {mode === defMode && mode !== 'yolo' ? ' · your default' : ''}
            </div>
          </div>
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
          <button
            type="button"
            className={`btn lg block${mode === 'yolo' ? ' danger fillb' : ' pri'}`}
            disabled={busy || !repo}
            onClick={start}
          >
            {mode === 'yolo' && <Icon name="bolt" size="s" />}
            {mode === 'yolo' ? 'Start in Yolo' : 'Start session'}
          </button>
        </div>
      </div>
    </>
  );
}
