import {
  type AgentBackendInfo,
  type ApprovalMode,
  type ChatItem,
  type FileChange,
  modelLabel,
  type PermissionRequest,
  PROVIDERS,
  type SessionSummary,
  type ToolCall,
} from '@aieditor/shared';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { UsageStrip } from '../../features/usage/UsageStrip.tsx';
import { useApp } from '../../state/app.tsx';
import { openInReview } from '../review/util.ts';
import { ModelRows } from './AgentPicker.tsx';
import { Composer, type ComposerHandle } from './Composer.tsx';
import { CrashCard, LoginCard, RateCard } from './Failures.tsx';
import {
  AutoDelegateControl,
  HubItemCard,
  reportedChildren,
  requestHandoff,
  SpawnCards,
  useSpawnRequests,
} from './hub/index.ts';
import { YoloConfirm } from './Modes.tsx';
import { PermissionCard } from './PermissionCard.tsx';
import { YoloTag } from './SessionTree.tsx';
import { DiffLines, patchRows } from './ToolCard.tsx';
import { makeRel } from './timeline/group.ts';
import { Timeline } from './timeline/Timeline.tsx';
import { isBusy, useEscape, useModels, useTranscript } from './useSessions.ts';

const wtLabel = (s: SessionSummary, repoPath: string | undefined) =>
  !repoPath || s.worktreePath === repoPath ? 'main checkout' : `wt/${s.worktreePath.split(/[\\/]/).pop()}`;

/** Edits a session made, for the header's files pill. */
function changedFiles(items: ChatItem[]) {
  const files = new Map<string, { a: number; d: number }>();
  for (const it of items) {
    // Proposed edits still waiting for approval are not in the files yet.
    if (
      it.kind !== 'tool' ||
      it.toolCall.status === 'awaiting-permission' ||
      it.toolCall.status === 'pending'
    )
      continue;
    for (const c of it.toolCall.changes ?? []) {
      if (c.reverted || (it.toolCall.status === 'completed' && c.additions + c.deletions === 0)) continue;
      const f = files.get(c.path) ?? { a: 0, d: 0 };
      f.a += c.additions;
      f.d += c.deletions;
      files.set(c.path, f);
    }
  }
  let a = 0;
  let d = 0;
  for (const f of files.values()) {
    a += f.a;
    d += f.d;
  }
  return { n: files.size, a, d, paths: [...files.keys()] };
}

/** Tool calls that ran while the session was in Yolo (ag-yolo marks them "ran without asking"). */
function yoloSpans(items: ChatItem[]): Set<string> {
  const out = new Set<string>();
  let on = false;
  for (const it of items) {
    if (it.kind === 'system' && it.code === 'yolo-on') on = true;
    else if (it.kind === 'system' && it.code === 'yolo-off') on = false;
    else if (
      on &&
      it.kind === 'tool' &&
      ['execute', 'fetch', 'edit', 'delete', 'move'].includes(it.toolCall.kind)
    )
      out.add(it.toolCall.id);
  }
  return out;
}

export function Chat({
  s,
  parent,
  sessions,
  info,
  perms,
  repoPath,
  narrow,
  reloadAgents,
  onSelect,
  onClose,
  headerExtra,
  aboveComposer,
  onSent,
}: {
  s: SessionSummary;
  parent: SessionSummary | undefined;
  sessions: SessionSummary[];
  info: AgentBackendInfo | undefined;
  perms: PermissionRequest[];
  repoPath: string | undefined;
  narrow: boolean;
  reloadAgents: (refresh: boolean) => Promise<AgentBackendInfo[]>;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** Claude native (W3): the Terminal toggle in the header. */
  headerExtra?: ReactNode;
  /** Claude native (W3): "Claude is asking you something" + the queued-message banner. */
  aboveComposer?: ReactNode;
  /** Claude native (W3): a slash command opens the TUI, where its output is. */
  onSent?: (text: string) => void;
}) {
  const { api, toast, setTab } = useApp();
  const { items } = useTranscript(s.id);
  const [yoloAsk, setYoloAsk] = useState(false);
  const [revert, setRevert] = useState<{ call: ToolCall; change: FileChange } | null>(null);
  const [menu, setMenu] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const label = PROVIDERS[s.provider].label;
  const files = useMemo(() => changedFiles(items), [items]);
  // The agent's own change is in the working tree: open that side, not a staged change of the same file.
  const review = (paths: string[]) => {
    openInReview({ paths, side: 'unstaged' });
    setTab('review');
  };
  const yolo = useMemo(() => yoloSpans(items), [items]);
  const myPerms = perms.filter((p) => p.sessionId === s.id);
  const spawnReqs = useSpawnRequests(s.id);
  const reported = useMemo(() => reportedChildren(items, s.id), [items, s.id]);
  const inWt = wtLabel(s, repoPath) !== 'main checkout';

  // Stick to the bottom while new items stream in, unless the user scrolled up.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run on every transcript change
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, myPerms.length, s.id]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the session changes
  useEffect(() => {
    stick.current = true;
  }, [s.id]);
  // Content also grows without a new item (live output, card actions): keep the bottom pinned.
  const content = useRef<HTMLDivElement>(null);
  const lastTop = useRef(0);
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  const setMode = async (m: ApprovalMode, confirmYolo = false) => {
    if (m === 'yolo' && !confirmYolo) {
      setYoloAsk(true);
      return;
    }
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
  const send = async (text: string) => {
    try {
      await api.call('session.prompt', { sessionId: s.id, text });
      stick.current = true;
      onSent?.(text);
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    }
  };
  const stop = () =>
    api.call('session.cancel', { sessionId: s.id }).catch((e: Error) => toast(e.message, 'error'));

  const isChild = s.origin === 'subagent';
  const signedOut = s.state === 'error' && s.statusLine === 'signed out';
  const crashed = s.state === 'error' && !signedOut;
  const working = isBusy(s.state);
  const placeholder = isChild
    ? `${label}’s own sub-agent: message its parent instead`
    : signedOut
      ? 'Message queued · sent after sign-in'
      : crashed
        ? 'Resume the session to continue…'
        : working
          ? `Message ${label}… it reads this when the current step ends`
          : `Reply to ${label}…`;

  // Only the newest failure card of each kind is actionable.
  const lastOf = (code: string) => {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it?.kind === 'system' && it.code === code) return it.id;
    }
    return null;
  };
  const activeCrash = crashed ? lastOf('crashed') : null;
  const activeLogin = signedOut ? lastOf('auth-expired') : null;
  const activeRate =
    s.state === 'waiting' && s.statusLine?.startsWith('retrying') ? lastOf('rate-limited') : null;

  // Items the shared timeline does not draw itself: failure cards and hub (W4) cards.
  const renderItem = (it: ChatItem): ReactNode | undefined => {
    if (it.kind === 'hub')
      return <HubItemCard key={it.id} item={it} viewer={s} sessions={sessions} onOpenSession={onSelect} />;
    if (it.kind !== 'system') return undefined;
    if (it.code === 'crashed')
      return (
        <CrashCard
          key={it.id}
          s={s}
          text={it.text}
          at={it.at}
          changedFiles={files.n}
          active={it.id === activeCrash}
        />
      );
    if (it.code === 'auth-expired')
      return (
        <LoginCard
          key={`${it.id}:${it.at}`}
          s={s}
          text={it.text}
          info={info}
          reloadAgents={reloadAgents}
          active={it.id === activeLogin}
        />
      );
    if (it.code === 'rate-limited')
      return <RateCard key={it.id} s={s} text={it.text} active={it.id === activeRate} />;
    if (it.code === 'yolo-on')
      return (
        <div key={it.id} className="row xs ag-center" style={{ color: 'var(--bad)' }}>
          <Icon name="bolt" size="s" />
          {it.text} · {new Date(it.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>
      );
    return undefined;
  };
  const rel = useMemo(() => makeRel([s.worktreePath, repoPath]), [s.worktreePath, repoPath]);
  const models = useModels(info);

  const meta = [label, s.backend.endsWith('-native') ? 'native' : 'ACP', wtLabel(s, repoPath)];
  return (
    <section className="panel grow ag-main" style={{ position: 'relative' }} data-testid="chat">
      <div className="ph ag-ph">
        <Avatar provider={s.provider} />
        <span className="ttl" title={s.title}>
          {s.title}
        </span>
        <span className="t3 sm ell ag-ph-meta" title={meta.join(' · ')}>
          {parent && (
            <button type="button" className="ag-link acc" onClick={() => onSelect(parent.id)}>
              ↑ {parent.title}
            </button>
          )}
          {parent ? ' · ' : ''}
          {meta.join(' · ')}
        </span>
        <ModelControl s={s} info={info} />
        {headerExtra}
        {info?.mock && (
          <span className="chip warn" title="Dev/QA mock agent, not the real CLI">
            MOCK
          </span>
        )}
        <div className="ag-ph-act">
          {s.mode === 'yolo' && (
            <button
              type="button"
              className="chip bad ag-chipbtn"
              style={{ fontWeight: 650 }}
              onClick={() => setMode('accept-edits')}
              title="Switch back to Accept edits"
            >
              <Icon name="bolt" size="s" />
              Yolo · no prompts
            </button>
          )}
          {!isChild && <AutoDelegateControl session={s} sessions={sessions} reported={reported} />}
          {files.n > 0 && (
            <button
              type="button"
              className="chip ag-chipbtn"
              onClick={() => review(files.paths)}
              data-testid="files-pill"
            >
              <Icon name="file" size="s" />
              {narrow ? files.n : `${files.n} file${files.n === 1 ? '' : 's'}`}{' '}
              <span className="acc">+{files.a}</span>
              {files.d > 0 && <span className="bad-t">−{files.d}</span>}
            </button>
          )}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn icon sm ghost"
              title="Session menu"
              onClick={() => setMenu((m) => !m)}
            >
              <Icon name="more" />
            </button>
            {menu && (
              <div
                className="pop"
                style={{ right: 0, top: 32, width: 220 }}
                onMouseLeave={() => setMenu(false)}
              >
                {working && !isChild && (
                  <button
                    type="button"
                    className="it"
                    onClick={() => {
                      setMenu(false);
                      stop();
                    }}
                  >
                    <Icon name="stop" size="s" />
                    Stop current step
                  </button>
                )}
                {!working && !isChild && s.state !== 'idle' && (
                  <button
                    type="button"
                    className="it"
                    onClick={() => {
                      setMenu(false);
                      api.call('session.retry', { sessionId: s.id }).catch(() => {});
                    }}
                  >
                    <Icon name="refresh" size="s" />
                    Resume session
                  </button>
                )}
                {!isChild && (
                  <button
                    type="button"
                    className="it"
                    data-testid="menu-autodelegate"
                    onClick={() => {
                      setMenu(false);
                      api
                        .call('hub.autoDelegate.set', { sessionId: s.id, enabled: !s.autoDelegate })
                        .catch((e: Error) => toast(e.message, 'error'));
                    }}
                  >
                    <Icon name="hub" size="s" />
                    {s.autoDelegate ? 'Turn off auto-delegate' : 'Auto-delegate sub-sessions'}
                  </button>
                )}
                {!isChild && (
                  <button
                    type="button"
                    className="it"
                    data-testid="menu-handoff"
                    onClick={() => {
                      setMenu(false);
                      requestHandoff({ sessionId: s.id });
                    }}
                  >
                    <Icon name="hub" size="s" />
                    Hand off to another agent…
                  </button>
                )}
                <button
                  type="button"
                  className="it"
                  onClick={() => {
                    setMenu(false);
                    onClose(s.id);
                  }}
                >
                  <Icon name="x" size="s" />
                  Close session
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="fill">
        <div
          className="ag-scroll"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            // Only a move up unpins: content growing under a programmatic scroll must not.
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            if (atBottom) stick.current = true;
            else if (el.scrollTop < lastTop.current) stick.current = false;
            lastTop.current = el.scrollTop;
          }}
        >
          <div className="stream ag-stream" ref={content}>
            {items.length === 0 && s.state === 'starting' && (
              <div className="t3 sm ag-center">Starting {label}…</div>
            )}
            <Timeline
              items={items}
              onUnsent={(itemId, action) => {
                if (action === 'send') stick.current = true;
                api
                  .call('session.unsent', { sessionId: s.id, itemId, action })
                  .catch((e: Error) => toast(e.message, 'error'));
              }}
              agent={{
                provider: s.provider,
                label,
                model: s.model ? modelLabel(s.model, models ?? undefined) : undefined,
                modelLabel: (id) => modelLabel(id, models ?? undefined),
              }}
              rel={rel}
              working={working && myPerms.length === 0 && spawnReqs.length === 0}
              statusLine={s.statusLine}
              renderItem={renderItem}
              tools={{
                ranUnasked: (id) => yolo.has(id),
                inWorktree: inWt,
                onRevert: (call, change) => setRevert({ call, change }),
                onOpenReview: (call) => review((call.changes ?? []).map((c) => c.path)),
                onOpenChild: onSelect,
              }}
            >
              {myPerms.map((p, i) => (
                <PermissionCard
                  key={p.id}
                  req={p}
                  provider={s.provider}
                  cwdLabel={wtLabel(s, repoPath)}
                  keys={i === 0}
                  onDenyWithNote={() => composer.current?.focus(`Tell ${label} why…`)}
                />
              ))}
              <SpawnCards requests={spawnReqs} />
            </Timeline>
          </div>
        </div>
      </div>
      {aboveComposer}
      <UsageStrip sessionId={s.id} provider={s.provider} />
      <Composer
        ref={composer}
        placeholder={placeholder}
        mode={s.mode}
        info={info}
        provider={s.provider}
        model={s.model ? modelLabel(s.model, models ?? undefined) : undefined}
        working={working && !isChild}
        disabled={isChild || signedOut || crashed}
        picker={isChild ? undefined : <ModelControl s={s} info={info} place="composer" />}
        onSend={send}
        onStop={stop}
        onMode={(m) => void setMode(m)}
      />
      {yoloAsk && (
        <YoloConfirm
          title={s.title}
          provider={s.provider}
          native={info?.modes.find((m) => m.mode === 'yolo')?.native}
          onCancel={() => setYoloAsk(false)}
          onConfirm={() => {
            setYoloAsk(false);
            void setMode('yolo', true);
          }}
        />
      )}
      {revert && (
        <RevertModal
          s={s}
          call={revert.call}
          change={revert.change}
          onDone={() => setRevert(null)}
          label={label}
        />
      )}
    </section>
  );
}

/** Revert an agent edit (ag-revert). Warns on conflict; the agent is told with its next prompt. */
function RevertModal({
  s,
  call,
  change,
  label,
  onDone,
}: {
  s: SessionSummary;
  call: ToolCall;
  change: FileChange;
  label: string;
  onDone: () => void;
}) {
  const { api } = useApp();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Reverting swaps the sides: what was added goes away, what was removed comes back.
  const rows = patchRows(change.patch ?? '', 20).map((r) => ({
    ...r,
    t: r.t === '+' ? ('-' as const) : r.t === '-' ? ('+' as const) : r.t,
  }));
  const firstLine = rows.find((r) => r.t !== ' ')?.n;
  const changed = rows.filter((r) => r.t !== ' ');
  const verb = changed.every((r) => r.t === '-')
    ? 'Removes'
    : changed.every((r) => r.t === '+')
      ? 'Restores'
      : 'Undoes the change at';
  useEscape(onDone);
  const others = (call.changes ?? []).filter((c) => c.revertible).length - 1;
  return (
    <div className="veil" data-testid="revert-modal">
      <div className="modal" style={{ width: 580 }} role="dialog" aria-modal="true">
        <div className="hd">
          <div className="glyph" style={{ width: 36, height: 36, borderRadius: 11 }}>
            <Icon name="undo" />
          </div>
          <span className="ttl">Revert this edit?</span>
        </div>
        <div className="bd">
          <div className="card" style={{ overflow: 'hidden' }}>
            <DiffLines rows={rows.filter((r) => r.t !== ' ')} />
          </div>
          <div className="t2 sm">
            {verb}{' '}
            {firstLine
              ? `line${changed.length > 1 ? 's' : ''} ${firstLine}${changed.length > 1 ? '…' : ''} of `
              : ''}
            <span className="mono">{change.path}</span>
            {others > 0 ? ` and ${others} more file${others === 1 ? '' : 's'} from this step` : ''}. Later
            edits to this file are kept. {label} is told its edit was reverted.
          </div>
          {err && <div className="note-k">{err}</div>}
        </div>
        <div className="ft">
          <button type="button" className="btn" onClick={onDone}>
            Cancel
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={busy}
            data-testid="revert-confirm"
            onClick={async () => {
              setBusy(true);
              try {
                await api.call('session.revertEdit', { sessionId: s.id, toolCallId: call.id });
                onDone();
              } catch (e) {
                setErr((e as Error).message);
                setBusy(false);
              }
            }}
          >
            Revert edit
          </button>
        </div>
      </div>
    </div>
  );
}

export { YoloTag };

/** The session's model in the header: a menu where the backend can switch mid-session, else read-only. */
/**
 * The session's model: in the header, and (`place="composer"`) as the composer's agent pill, so the
 * model can be switched from where the user types. The composer place renders nothing when the
 * backend cannot switch, leaving the composer's own static pill.
 */
function ModelControl({
  s,
  info,
  place = 'header',
}: {
  s: SessionSummary;
  info: AgentBackendInfo | undefined;
  place?: 'header' | 'composer';
}) {
  const { api, toast } = useApp();
  const models = useModels(info);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const label = modelLabel(s.model, models ?? undefined);
  const can = Boolean(info?.modelSwitch) && !s.parentId && (models?.length ?? 0) > 0;
  if (!can) {
    if (place === 'composer') return null;
    return (
      <span
        className="chip ag-model-ro"
        title={s.parentId ? "Uses its parent's model" : 'This agent keeps its model for the whole session'}
        data-testid="model-chip"
      >
        {label}
      </span>
    );
  }
  return (
    <span ref={ref} className="ag-agentpick">
      {place === 'composer' ? (
        <button
          type="button"
          className="pill ghost sm ag-cmp-agent"
          style={{ height: 26 }}
          aria-haspopup="menu"
          aria-expanded={open}
          title="Switch model"
          onClick={() => setOpen((o) => !o)}
          data-testid="composer-model"
        >
          <Avatar provider={s.provider} size="s" />
          <span className="xs t2 ell">{label}</span>
          <Icon name="cd" size="s" />
        </button>
      ) : (
        <button
          type="button"
          className="chip ag-chipbtn"
          aria-haspopup="menu"
          aria-expanded={open}
          title="Switch model"
          onClick={() => setOpen((o) => !o)}
          data-testid="model-chip"
        >
          {label}
          <Icon name="cd" size="s" />
        </button>
      )}
      {open && (
        <div
          className={`pop ag-model-pop ${place === 'composer' ? 'above' : 'below'}`}
          role="menu"
          data-testid="model-menu"
        >
          <div className="cap">Model · this session</div>
          <ModelRows
            models={models}
            cur={s.model}
            withDefault={false}
            onPick={(m) => {
              setOpen(false);
              if (!m || m === s.model) return;
              api
                .call('session.setModel', { sessionId: s.id, model: m })
                .catch((e: Error) => toast(e.message, 'error'));
            }}
          />
        </div>
      )}
    </span>
  );
}
