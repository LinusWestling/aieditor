import {
  type AgentBackendInfo,
  APP_NAME,
  type ApprovalMode,
  type ChatItem,
  type NativeAttention,
  type PermissionRequest,
  type SessionState,
  type SessionSummary,
  type TerminalInfo,
  type ToolCall,
  type ToolKind,
} from '@aieditor/shared';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useEvent } from '../../../api/hooks.ts';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { XtermView } from '../../../features/terminal/XtermView.tsx';
import { UsageStrip } from '../../../features/usage/UsageStrip.tsx';
import { useApp } from '../../../state/app.tsx';
import { Composer, type ComposerHandle } from '../Composer.tsx';
import { YoloConfirm } from '../Modes.tsx';
import './native.css';

/**
 * Claude native mode (ag-native, ag-native-perm, ag-native-hide; D22). The real `claude` runs in
 * a PTY on the left; the rail on the right is a read-only structured view built from its hooks
 * and transcript. Approving here answers Claude's own pending prompt through the hook reply, never
 * with keystrokes (ARCHITECTURE §4.3 rule 8). The phone gets the rail only: no raw terminal (D15).
 */
export function NativeSessionView({
  s,
  sessions,
  modeControl,
  info,
  onSelect,
}: {
  s: SessionSummary;
  /** The repo's sessions (for sub-agents). */
  sessions: SessionSummary[];
  /** W2's mode pill + picker; a static pill when absent. */
  modeControl?: ReactNode;
  /** agents.list entry for claude-native (the composer's agent pill). */
  info?: AgentBackendInfo | undefined;
  onSelect?: (sessionId: string) => void;
}) {
  const { api, conn, setTab, toast } = useApp();
  const desktop = api.role === 'desktop';
  const [hidden, setHidden] = useState(() => readHidden());
  const items = useItems(s.id);
  const attention = useAttention(s.id);
  const composer = useRef<ComposerHandle>(null);
  const [yoloAsk, setYoloAsk] = useState(false);
  const termHost = useRef<HTMLDivElement>(null);
  const focusTerminal = () =>
    termHost.current?.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea')?.focus();
  const send = async (text: string) => {
    try {
      await api.call('session.prompt', { sessionId: s.id, text });
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    }
  };
  const stop = () =>
    api.call('session.cancel', { sessionId: s.id }).catch((e: Error) => toast(e.message, 'error'));
  const setMode = async (m: ApprovalMode, confirmYolo = false) => {
    if (m === 'yolo' && !confirmYolo) return setYoloAsk(true);
    try {
      await api.call('session.setMode', {
        sessionId: s.id,
        mode: m,
        ...(confirmYolo ? { confirmYolo } : {}),
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  /** The user's own click on a dialog option: arrow keys to it, then Enter, like typing them. */
  const choose = (n: number) => {
    const d = attention?.dialog;
    const tid = attention?.terminalId;
    if (!d || !tid) return;
    const from = d.options.find((o) => o.selected)?.n ?? 1;
    const step = n > from ? '\x1b[B' : '\x1b[A';
    const data = `${step.repeat(Math.abs(n - from))}\r`;
    api.call('terminal.write', { terminalId: tid, data }).catch((e: Error) => toast(e.message, 'error'));
    focusTerminal();
  };
  const children = useMemo(() => sessions.filter((x) => x.parentId === s.id), [sessions, s.id]);
  const perms = usePerms(useMemo(() => new Set([s.id, ...children.map((c) => c.id)]), [s.id, children]));
  const terminal = useSessionTerminal(desktop ? s : null);

  useEffect(() => {
    try {
      localStorage.setItem(HIDE_KEY, hidden ? '1' : '0');
    } catch {}
  }, [hidden]);

  const tools = useMemo(() => items.flatMap((it) => (it.kind === 'tool' ? [it.toolCall] : [])), [items]);
  const failed = useMemo(() => failedPrompt(items), [items]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const resend = (text: string) =>
    api.call('session.prompt', { sessionId: s.id, text }).catch((e: Error) => toast(e.message, 'error'));

  const respond = (p: PermissionRequest, optionId: string) =>
    api
      .call('permission.respond', { requestId: p.id, optionId })
      .catch((e: Error) => toast(e.message, 'error'));

  const where = s.worktreePath ? worktreeLabel(s.worktreePath) : '';
  const meta = ['native', s.model ?? 'default model', where].filter(Boolean).join(' · ');

  return (
    <>
      <section className="panel grow native-main" data-testid="native-session">
        <div className="ph">
          <Avatar provider="claude" />
          <span className="ttl ell">{s.title}</span>
          <span className="t3 sm ell">{meta}</span>
          <span className="sp" />
          {modeControl}
          {desktop && (
            <button
              type="button"
              className="btn icon sm ghost"
              title={hidden ? 'Show activity' : 'Hide activity'}
              aria-pressed={!hidden}
              data-testid="native-toggle-rail"
              onClick={() => setHidden((h) => !h)}
            >
              <Icon name="panel" size="s" />
            </button>
          )}
        </div>
        {failed && failed.id !== dismissed && (
          <div className="banner warn native-notice" role="alert" data-testid="native-notice">
            <Icon name="warn" size="s" />
            <span className="ell" style={{ flex: 1 }}>
              {failed.text}
            </span>
            {failed.prompt !== undefined && (
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setDismissed(failed.id);
                  void resend(failed.prompt as string);
                }}
              >
                <Icon name="send" size="s" />
                Send again
              </button>
            )}
            <button
              type="button"
              className="btn icon sm ghost"
              title="Dismiss"
              onClick={() => setDismissed(failed.id)}
            >
              <Icon name="x" size="s" />
            </button>
          </div>
        )}
        {attention?.dialog && (
          <div className="native-ask" role="alert" data-testid="native-ask">
            <div className="row native-ask-hd">
              <span className="glyph warn">
                <Icon name="warn" />
              </span>
              <div className="native-ask-txt">
                <div className="b">Claude is asking you something</div>
                <div className="t2 sm ell">{attention.dialog.title ?? 'See its terminal below.'}</div>
              </div>
            </div>
            {desktop ? (
              <div className="row native-ask-opts">
                {attention.dialog.options.map((o) => (
                  <button
                    key={o.n}
                    type="button"
                    // The highlight is Claude's cursor, not a recommendation: same weight for every option.
                    className={`btn sm${o.selected ? ' native-ask-cur' : ''}`}
                    title={o.selected ? 'Highlighted in Claude’s terminal' : undefined}
                    onClick={() => choose(o.n)}
                  >
                    {o.label}
                  </button>
                ))}
                <button type="button" className="btn sm ghost" onClick={focusTerminal}>
                  <Icon name="term" size="s" />
                  Answer in the terminal
                </button>
              </div>
            ) : (
              <div className="t3 sm">Answer it in Claude’s terminal on your desktop.</div>
            )}
          </div>
        )}
        {attention?.queued && (
          <div className="banner native-queued" data-testid="native-queued">
            <Icon name="history" size="s" />
            <span className="ell" style={{ flex: 1 }}>
              Queued: <span className="b">{attention.queued}</span>
              <span className="t3"> · sends when Claude’s input box is free</span>
            </span>
            <button type="button" className="btn sm ghost" onClick={stop}>
              Cancel
            </button>
          </div>
        )}
        <div className="fill native-term" ref={termHost}>
          {!desktop ? (
            <div className="empty t3 sm">
              <Icon name="monitor" />
              <span>Claude Code runs in a terminal on your desktop. Approvals and activity are below.</span>
            </div>
          ) : terminal ? (
            <XtermView key={terminal.id} terminalId={terminal.id} autoFocus alwaysDark />
          ) : (
            <TermPlaceholder s={s} connected={conn === 'open'} />
          )}
        </div>
        <div className="native-usage">
          <UsageStrip sessionId={s.id} provider="claude" />
        </div>
        <Composer
          ref={composer}
          placeholder="Message Claude… (goes into its terminal when the input box is free)"
          mode={s.mode}
          info={info}
          provider="claude"
          model={s.model}
          working={s.state === 'running' || s.state === 'waiting'}
          onSend={send}
          onStop={stop}
          onMode={(m) => void setMode(m)}
        />
        {yoloAsk && (
          <YoloConfirm
            title={s.title}
            provider="claude"
            native={info?.modes.find((m) => m.mode === 'yolo')?.native}
            onCancel={() => setYoloAsk(false)}
            onConfirm={() => {
              setYoloAsk(false);
              void setMode('yolo', true);
            }}
          />
        )}
      </section>
      {hidden && desktop ? (
        <button
          type="button"
          className="panel irail native-irail"
          title="Show activity"
          data-testid="native-irail"
          onClick={() => setHidden(false)}
        >
          {perms.length > 0 ? (
            <>
              <span className="dot wait" />
              <span className="t3 xs native-vert">
                {perms.length} approval{perms.length === 1 ? '' : 's'}
              </span>
            </>
          ) : (
            <>
              <span className={`dot ${stateDot(s.state)}`} />
              <span className="t3 xs native-vert">activity</span>
            </>
          )}
        </button>
      ) : (
        <ActivityRail
          s={s}
          tools={tools}
          perms={perms}
          subs={children}
          wide={!desktop}
          onRespond={respond}
          onSelect={onSelect}
          onReview={() => setTab('review')}
        />
      )}
    </>
  );
}

const HIDE_KEY = `${APP_NAME}.native.hideRail`;
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function TermPlaceholder({ s, connected }: { s: SessionSummary; connected: boolean }) {
  const { api, toast } = useApp();
  const ended = s.state === 'error' || s.state === 'stopped' || s.state === 'done';
  if (!connected) return <div className="empty t3 sm">Reconnecting…</div>;
  if (!ended) return <div className="empty t3 sm">Starting Claude Code…</div>;
  return (
    <div className="empty t3 sm">
      <span>Claude Code is not running{s.statusLine ? ` · ${s.statusLine}` : ''}.</span>
      <button
        type="button"
        className="btn sm"
        onClick={() =>
          api.call('session.retry', { sessionId: s.id }).catch((e: Error) => toast(e.message, 'error'))
        }
      >
        <Icon name="refresh" size="s" />
        Start again
      </button>
    </div>
  );
}

/* ---------------- activity rail ---------------- */

function ActivityRail({
  s,
  tools,
  perms,
  subs,
  wide,
  onRespond,
  onSelect,
  onReview,
}: {
  s: SessionSummary;
  tools: ToolCall[];
  perms: PermissionRequest[];
  subs: SessionSummary[];
  wide: boolean;
  onRespond: (p: PermissionRequest, optionId: string) => void;
  onSelect?: (id: string) => void;
  onReview: () => void;
}) {
  const { api, toast } = useApp();
  const now = tools.filter((t) => t.status === 'running' || t.status === 'pending');
  const recent = tools.slice(-40).reverse();
  const files = changedFiles(tools);
  const lastRevertible = [...tools].reverse().find((t) => t.changes?.some((c) => c.revertible && c.patch));

  const revert = async () => {
    if (!lastRevertible) return;
    const names = (lastRevertible.changes ?? []).map((c) => c.path).join(', ');
    if (!window.confirm(`Revert Claude’s last edit to ${names}? Claude is told on its next turn.`)) return;
    try {
      await api.call('session.revertEdit', { sessionId: s.id, toolCallId: lastRevertible.id });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <aside className={`panel rail native-rail${wide ? ' wide' : ''}`} data-testid="native-rail">
      <div className="ph">
        <span className="cap">Activity</span>
        <span className="sp" />
        <span className="t3 xs">hooks + transcript</span>
      </div>
      <div className="fill">
        <div className="list" style={{ gap: 'var(--s1)' }}>
          {perms.map((p) => (
            <ApprovalCard key={p.id} p={p} onRespond={onRespond} />
          ))}
          {now.length > 0 && (
            <>
              <div className="cap native-cap">Now</div>
              {now.map((t) => (
                <ToolRow key={t.id} t={t} />
              ))}
            </>
          )}
          <div className="cap native-cap">Tool calls</div>
          {recent.length === 0 ? (
            <div className="t3 xs native-none">Nothing yet. Type in the terminal to start.</div>
          ) : (
            recent.map((t) => <ToolRow key={t.id} t={t} />)
          )}
          {subs.length > 0 && (
            <>
              <div className="cap native-cap">Sub-agents</div>
              {subs.map((c) => (
                <button type="button" key={c.id} className="frow native-btn" onClick={() => onSelect?.(c.id)}>
                  <span className={`dot ${stateDot(c.state)}`} />
                  <span className="nm sm">{c.title}</span>
                  {c.statusLine && <span className="t3 xs ell native-sl">{c.statusLine}</span>}
                </button>
              ))}
            </>
          )}
          {files.length > 0 && (
            <>
              <div className="cap native-cap">Changed files</div>
              {files.map((f) => (
                <button
                  type="button"
                  key={f.path}
                  className="frow native-btn"
                  title="Open in Code review"
                  onClick={onReview}
                >
                  <span className={`gst ${f.added ? 'A' : 'M'}`}>{f.added ? 'A' : 'M'}</span>
                  <span className={`nm mono xs${f.reverted ? ' native-reverted' : ''}`}>{f.path}</span>
                  {f.reverted ? (
                    <span className="t3 xs">reverted</span>
                  ) : (
                    <span className="n">
                      <span className="a">+{f.additions}</span> <span className="d">−{f.deletions}</span>
                    </span>
                  )}
                </button>
              ))}
              <div className="row" style={{ padding: 'var(--s2)', gap: 'var(--s2)' }}>
                <button
                  type="button"
                  className="btn sm ghost"
                  disabled={!lastRevertible}
                  title={
                    lastRevertible
                      ? 'Revert Claude’s last edit'
                      : 'Nothing to revert from here: use Code review'
                  }
                  onClick={revert}
                >
                  <Icon name="undo" size="s" />
                  Revert
                </button>
                <button type="button" className="btn sm" onClick={onReview}>
                  Review
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}

function ApprovalCard({
  p,
  onRespond,
}: {
  p: PermissionRequest;
  onRespond: (p: PermissionRequest, optionId: string) => void;
}) {
  const allow =
    p.options.find((o) => o.kind === 'allow_once') ?? p.options.find((o) => o.kind.startsWith('allow'));
  const deny =
    p.options.find((o) => o.kind === 'reject_once') ?? p.options.find((o) => o.kind.startsWith('reject'));
  const what = p.detail.command ?? p.detail.url ?? p.detail.paths?.join(', ') ?? p.detail.tool ?? '';
  return (
    <div className="tc ask native-ask" data-testid="native-approval">
      <div className="h">
        <span className="dot wait" />
        <span className="ttl">{p.title || 'Approval needed'}</span>
        {p.agentId && <span className="t3 xs">sub-agent</span>}
      </div>
      {what && <div className="cmd">{what}</div>}
      <div className="bd acts" style={{ borderTop: 0 }}>
        {allow && (
          <button type="button" className="btn pri sm" onClick={() => onRespond(p, allow.id)}>
            Allow once
          </button>
        )}
        {deny && (
          <button type="button" className="btn sm" onClick={() => onRespond(p, deny.id)}>
            Deny
          </button>
        )}
        <span className="t3 xs">answers Claude’s own prompt</span>
      </div>
    </div>
  );
}

const KIND_LABEL: Record<ToolKind, [string, string]> = {
  read: ['read', 'read'],
  edit: ['edit', 'edit'],
  delete: ['edit', 'delete'],
  move: ['edit', 'move'],
  search: ['search', 'search'],
  execute: ['term', 'shell'],
  think: ['agent', 'think'],
  fetch: ['globe', 'fetch'],
  hub: ['hub', 'hub'],
  agent: ['agent', 'agent'],
  other: ['more', 'tool'],
};

function ToolRow({ t }: { t: ToolCall }) {
  const [icon, label] = KIND_LABEL[t.kind] ?? KIND_LABEL.other;
  const dot =
    t.status === 'awaiting-permission'
      ? 'wait'
      : t.status === 'running' || t.status === 'pending'
        ? 'run'
        : t.status === 'failed'
          ? 'err'
          : 'done';
  const ch = t.changes?.[0];
  return (
    <div className="frow native-tool" title={t.title}>
      <span className={`dot ${dot}`} />
      <span className="kind">
        <Icon name={icon} />
        {label}
      </span>
      <span className="nm mono xs">{t.title}</span>
      {ch && (
        <span className="n">
          <span className="a">+{ch.additions}</span> <span className="d">−{ch.deletions}</span>
        </span>
      )}
    </div>
  );
}

/* ---------------- data ---------------- */

/** `native.attention`: a terminal dialog to answer and/or a queued message (W3). */
function useAttention(sessionId: string): NativeAttention | null {
  const { api, conn } = useApp();
  const [a, setA] = useState<NativeAttention | null>(null);
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('native.attention', { sessionId }).then(
      (r) => live && setA(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn, sessionId]);
  useEvent('native.attention', (ev) => {
    if (ev.sessionId === sessionId) setA(ev);
  });
  return a;
}

function useItems(sessionId: string): ChatItem[] {
  const { api, conn } = useApp();
  const [items, setItems] = useState<ChatItem[]>([]);
  useEffect(() => {
    setItems([]);
    if (conn !== 'open') return;
    let live = true;
    api.call('session.get', { sessionId }).then(
      (r) => live && setItems(r.items),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn, sessionId]);
  useEvent('session.item', (ev) => {
    if (ev.sessionId !== sessionId) return;
    setItems((cur) => {
      const i = cur.findIndex((x) => x.id === ev.item.id);
      if (i < 0) return [...cur, ev.item];
      const next = cur.slice();
      next[i] = ev.item;
      return next;
    });
  });
  return items;
}

function usePerms(ids: Set<string>): PermissionRequest[] {
  const { api, conn } = useApp();
  const [all, setAll] = useState<PermissionRequest[]>([]);
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('permission.list', {}).then(
      (p) => live && setAll(p),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn]);
  useEvent('permission.requested', (p) => setAll((l) => [...l.filter((x) => x.id !== p.id), p]));
  useEvent('permission.resolved', (r) => setAll((l) => l.filter((x) => x.id !== r.requestId)));
  return useMemo(() => all.filter((p) => ids.has(p.sessionId)), [all, ids]);
}

/** The PTY of this session; a restart (mode switch, Start again) opens a new one. */
function useSessionTerminal(s: SessionSummary | null): TerminalInfo | null {
  const { api, conn } = useApp();
  const [term, setTerm] = useState<TerminalInfo | null>(null);
  const id = s?.id;
  const repoId = s?.repoId;
  // Refetch when the state changes too: a restart reuses no terminal id.
  const state = s?.state;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `state` is the refetch trigger
  useEffect(() => {
    if (!id || !repoId || conn !== 'open') {
      setTerm(null);
      return;
    }
    let live = true;
    api.call('terminal.list', { repoId }).then(
      (l) => {
        if (!live) return;
        const mine = l.filter((t) => t.sessionId === id);
        setTerm((cur) => mine.find((t) => t.id === cur?.id) ?? mine.at(-1) ?? null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn, id, repoId, state]);
  useEvent('terminal.opened', (t) => {
    if (id && t.sessionId === id) setTerm(t);
  });
  return term;
}

interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
  /** Created by Claude in this session (first change came from /dev/null). */
  added: boolean;
  /** Every change to it was reverted from here. */
  reverted: boolean;
}

function changedFiles(tools: ToolCall[]): ChangedFile[] {
  const by = new Map<string, ChangedFile>();
  for (const t of tools) {
    // Only edits that happened: a pending call's changes are a proposal awaiting approval.
    if (t.status !== 'completed') continue;
    for (const c of t.changes ?? []) {
      const cur = by.get(c.path);
      // A change with a patch that is no longer revertible was reverted (session.revertEdit).
      const reverted = Boolean(c.patch) && !c.revertible;
      by.set(c.path, {
        path: c.path,
        additions: (cur?.additions ?? 0) + (reverted ? 0 : c.additions),
        deletions: (cur?.deletions ?? 0) + (reverted ? 0 : c.deletions),
        added: cur ? cur.added : /^--- \/dev\/null$/m.test(c.patch ?? ''),
        reverted: (cur ? cur.reverted : true) && reverted,
      });
    }
  }
  return [...by.values()];
}

function worktreeLabel(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  const i = parts.findIndex((x) => x.endsWith('.wt'));
  return i >= 0 ? `wt/${parts.slice(i + 1).join('/')}` : 'main checkout';
}

function stateDot(s: SessionState): string {
  return {
    starting: 'run',
    running: 'run',
    waiting: 'wait',
    idle: 'idle',
    done: 'done',
    error: 'err',
    stopped: 'done',
  }[s];
}

/**
 * A prompt the gate did not deliver (ARCHITECTURE §4.3): the registry records it as a system error
 * right after its user item. Nothing else shows it in native mode, where the terminal is the chat.
 * Other errors since the last prompt show too, without Send again.
 */
function failedPrompt(items: ChatItem[]): { id: string; text: string; prompt?: string } | null {
  let u = -1;
  for (let i = items.length - 1; i >= 0; i--)
    if (items[i]?.kind === 'user') {
      u = i;
      break;
    }
  const after = items[u + 1];
  if (u >= 0 && after?.kind === 'system' && after.level === 'error') {
    const user = items[u] as Extract<ChatItem, { kind: 'user' }>;
    return { id: after.id, text: `Not sent: ${after.text}`, prompt: user.text };
  }
  for (let i = items.length - 1; i > u; i--) {
    const it = items[i];
    if (it?.kind === 'system' && it.level === 'error') return { id: it.id, text: it.text };
  }
  return null;
}
