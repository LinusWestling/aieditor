import type { ChatItem, FileChange, ProviderId, ToolCall } from '@aieditor/shared';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { ToolCard } from '../ToolCard.tsx';
import {
  elapsed,
  foldSummary,
  groupTimeline,
  orderItems,
  type Part,
  timeLabel,
  type UserItem,
} from './group.ts';
import { Markdown } from './Markdown.tsx';

/** Who speaks in the agent turns. */
export interface TimelineAgent {
  provider: ProviderId;
  /** "Claude Code" */
  label: string;
  /** Model label for the turn header ("Opus 5.5"); omitted when the CLI default is used. */
  model?: string | undefined;
  /** Label for a model id an agent item reports (per-turn model after a switch). */
  modelLabel?: (id: string) => string;
}

/** Tool card actions. All optional: a read-only timeline (a transcript viewer, W3's native view) omits them. */
export interface TimelineToolActions {
  ranUnasked?: (toolCallId: string) => boolean;
  inWorktree?: boolean;
  onRevert?: (call: ToolCall, change: FileChange) => void;
  onOpenReview?: (call: ToolCall) => void;
  onOpenChild?: (sessionId: string) => void;
}

/**
 * The chat timeline (shared by ACP sessions, sub-agents and W3's Claude native view). Feed it the plain
 * `ChatItem[]` event list; it groups turns, renders Markdown, folds finished work and shows a streaming
 * indicator. Items it should not render itself (failure cards, hub cards) go through `renderItem`.
 */
export function Timeline({
  items,
  agent,
  rel = (s) => s,
  working = false,
  statusLine,
  renderItem,
  tools = {},
  onUnsent,
  children,
}: {
  items: ChatItem[];
  agent: TimelineAgent;
  /** Display rewrite for paths (see `makeRel`). */
  rel?: (s: string) => string;
  /** The agent is busy: the newest turn is live (streaming indicator, no folding of its text). */
  working?: boolean;
  statusLine?: string | undefined;
  /** Return a node to replace the default rendering of an item, or undefined to keep it. */
  renderItem?: (it: ChatItem) => ReactNode | undefined;
  tools?: TimelineToolActions;
  /** Send or drop a message that never reached the agent (shown as "Not sent · Send · Discard"). */
  onUnsent?: (itemId: string, action: 'send' | 'discard') => void;
  /** Rendered after the last turn (permission cards, spawn requests). */
  children?: ReactNode;
}) {
  const { main, pending } = useMemo(() => orderItems(items), [items]);
  const blocks = useMemo(() => groupTimeline(main, working), [main, working]);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const lastItem = main[main.length - 1];
  const streaming = lastItem?.kind === 'agent' && Boolean(lastItem.streaming);
  // The working row with its timer, whenever the agent is busy and not visibly streaming text, so the chat
  // never looks frozen between transcript writes. Counted from the user message that started the turn.
  const showTyping = working && !streaming;
  const lastBlock = blocks[blocks.length - 1];
  const since = useMemo(() => {
    for (let i = main.length - 1; i >= 0; i--) {
      const it = main[i];
      if (it?.kind === 'user') return it.sentAt ?? it.at;
    }
    return lastBlock?.t === 'turn' ? lastBlock.at : undefined;
  }, [main, lastBlock]);
  const typing = <Typing line={statusLine} who={agent.label} since={since} />;

  const one = (it: ChatItem): ReactNode => {
    const custom = renderItem?.(it);
    if (custom !== undefined) return custom;
    return <DefaultItem key={it.id} it={it} rel={rel} tools={tools} />;
  };
  const part = (p: Part): ReactNode =>
    p.t === 'item' ? (
      one(p.item)
    ) : (
      <Fold key={p.id} part={p} open={open.has(p.id)} onToggle={() => toggle(p.id)}>
        {p.items.map(one)}
      </Fold>
    );

  return (
    <div className="ag-tl" data-testid="timeline">
      {blocks.map((b) =>
        b.t === 'user' ? (
          <UserBubble key={b.item.id} item={b.item} />
        ) : (
          <section key={b.id} className="ag-turn" data-testid="turn">
            <TurnHeader
              agent={b.model ? { ...agent, model: agent.modelLabel?.(b.model) ?? b.model } : agent}
              at={b.at}
              live={b.last && working}
            />
            <div className="ag-turn-bd">
              {b.parts.map(part)}
              {b.last && showTyping && typing}
            </div>
          </section>
        ),
      )}
      {showTyping && lastBlock?.t !== 'turn' && (
        <section className="ag-turn">
          <TurnHeader agent={agent} at={new Date().toISOString()} live />
          <div className="ag-turn-bd">{typing}</div>
        </section>
      )}
      {pending.map((u) => (
        <UserBubble key={u.id} item={u} onUnsent={onUnsent} />
      ))}
      {children}
    </div>
  );
}

function UserBubble({
  item,
  onUnsent,
}: {
  item: UserItem;
  onUnsent?: ((itemId: string, action: 'send' | 'discard') => void) | undefined;
}) {
  const t = timeLabel(item.at);
  const d = item.delivery;
  return (
    <div className={`ag-user${d === 'queued' || d === 'not-sent' ? ` ${d}` : ''}`} data-testid="msg-user">
      <div className="ag-bubble me" title={t.full}>
        {item.text}
      </div>
      {d === 'queued' ? (
        <span className="ag-deliv" data-testid="msg-queued">
          <Icon name="clock" size="s" />
          Queued · sent when the step ends
        </span>
      ) : d === 'not-sent' ? (
        <span className="ag-deliv warn-t" data-testid="msg-not-sent">
          <Icon name="warn" size="s" />
          Not sent · you stopped the turn
          {onUnsent && (
            <>
              <button type="button" className="btn sm" onClick={() => onUnsent(item.id, 'send')}>
                Send now
              </button>
              <button type="button" className="btn sm ghost" onClick={() => onUnsent(item.id, 'discard')}>
                Discard
              </button>
            </>
          )}
        </span>
      ) : (
        <span className="ag-ts">
          {item.source === 'device' ? 'from phone · ' : ''}
          {t.short}
        </span>
      )}
    </div>
  );
}

function TurnHeader({ agent, at, live }: { agent: TimelineAgent; at: string; live: boolean }) {
  const t = timeLabel(at);
  return (
    <div className="ag-turn-h">
      <Avatar provider={agent.provider} size="s" />
      <b className="sm">{agent.label}</b>
      {agent.model && <span className="t3 xs ell">{agent.model}</span>}
      {live && <span className="dot run" title="Working" />}
      <span className="ag-ts" title={t.full}>
        {t.short}
      </span>
    </div>
  );
}

/** "Claude Code is working · 12s" (or the live status line), ticking every second. */
function Typing({ line, who, since }: { line: string | undefined; who: string; since: string | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const start = since ? Date.parse(since) : Number.NaN;
  const el = Number.isNaN(start) ? '' : elapsed(now - start);
  return (
    <div className="ag-typing t3 sm" data-testid="typing">
      <span className="ag-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span className="ell" aria-live="polite">
        {line && line !== 'running' && line !== 'working' ? line : `${who} is working`}
      </span>
      {el && (
        <span className="ag-elapsed" aria-hidden>
          {`· ${el}`}
        </span>
      )}
    </div>
  );
}

function Fold({
  part,
  open,
  onToggle,
  children,
}: {
  part: Extract<Part, { t: 'fold' }>;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const sum = foldSummary(part.calls);
  return (
    <div className={`ag-fold${open ? ' open' : ''}`} data-testid="fold">
      <button type="button" className="ag-fold-h" aria-expanded={open} onClick={onToggle}>
        <Icon name={open ? 'cd' : 'cr'} size="s" />
        <span className="ag-fold-t">
          <b>Finished</b> · {sum.text}
          {sum.failed > 0 && <span className="bad-t"> · {sum.failed} failed</span>}
          {sum.stopped > 0 && <span className="warn-t"> · {sum.stopped} stopped</span>}
        </span>
      </button>
      {open && <div className="ag-fold-bd">{children}</div>}
    </div>
  );
}

/** Default rendering for each item kind. */
function DefaultItem({
  it,
  rel,
  tools,
}: {
  it: ChatItem;
  rel: (s: string) => string;
  tools: TimelineToolActions;
}) {
  switch (it.kind) {
    case 'user':
      return <UserBubble item={it} />;
    case 'agent':
      return (
        <div className="ag-bubble ag-agent" data-testid="msg-agent" title={timeLabel(it.at).full}>
          <Markdown text={it.text} rel={rel} />
          {it.streaming && <span className="caret" />}
        </div>
      );
    case 'thought':
      return (
        <details className="ag-thought t3 sm">
          <summary>
            <Icon name="spark" size="s" />
            <span className="ell">{it.text.split('\n')[0]}</span>
          </summary>
          <div className="ag-thought-bd">{it.text}</div>
        </details>
      );
    case 'plan':
      return (
        <div className="tc" data-testid="plan-card">
          <div className="h">
            <span className="kind">
              <Icon name="layers" />
              plan
            </span>
            <span className="sp" />
            <span className="meta">
              {it.entries.filter((e) => e.status === 'completed').length}/{it.entries.length}
            </span>
          </div>
          <div className="bd stack" style={{ gap: 4 }}>
            {it.entries.map((e, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: plan entries have no ids
              <div key={j} className="row sm ag-plan-row">
                <span
                  className={`chk${e.status === 'completed' ? ' on' : e.status === 'in_progress' ? ' part' : ''}`}
                />
                <span className={e.status === 'completed' ? 't3' : ''}>{rel(e.content)}</span>
              </div>
            ))}
          </div>
        </div>
      );
    case 'tool':
      return (
        <ToolCard
          call={it.toolCall}
          rel={rel}
          ranUnasked={tools.ranUnasked?.(it.toolCall.id) ?? false}
          inWorktree={tools.inWorktree ?? false}
          {...(tools.onRevert ? { onRevert: tools.onRevert } : {})}
          {...(tools.onOpenReview ? { onOpenReview: () => tools.onOpenReview?.(it.toolCall) } : {})}
          {...(tools.onOpenChild ? { onOpenChild: tools.onOpenChild } : {})}
        />
      );
    case 'hub':
      return (
        <blockquote className="ag-bubble ag-hubq t2 sm">
          <span className="cap">{it.direction}</span>
          <div className="ag-wrap">{it.text}</div>
        </blockquote>
      );
    case 'system':
      return (
        <div
          className={`row xs ag-center ag-sys ${it.level === 'error' ? 'bad-t' : it.level === 'warn' ? 'warn-t' : 't3'}`}
          title={timeLabel(it.at).full}
        >
          {it.level !== 'info' && <Icon name="warn" size="s" />}
          <span className="ag-wrap">{rel(it.text)}</span>
        </div>
      );
  }
}
