import { type PermissionRequest, PROVIDERS, type SessionSummary } from '@aieditor/shared';
import { useMemo } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { stateDot, treeOrder } from './useSessions.ts';

export function YoloTag() {
  return (
    <span className="yolo-tag" title="Yolo: this session runs without approval prompts">
      <Icon name="bolt" />
      YOLO
    </span>
  );
}

function subLine(
  s: SessionSummary,
  waiting: boolean,
  parent?: SessionSummary,
): { text: string; cls: string } {
  // "worktree": a child working in its own checkout, not its parent's.
  const ownWt = parent !== undefined && s.worktreePath !== parent.worktreePath;
  if (waiting) return { text: ownWt ? 'needs you · worktree' : 'needs you', cls: 'ac' };
  if (s.state === 'error')
    return { text: s.statusLine ?? 'stopped', cls: s.statusLine === 'signed out' ? 'warn' : 'bad' };
  const base = s.statusLine ?? s.state;
  if (s.origin === 'subagent') return { text: `own sub-agent · ${base}`, cls: '' };
  if (s.mode === 'yolo' && (s.state === 'running' || s.state === 'starting'))
    return { text: `yolo · ${base}`, cls: '' };
  return { text: base, cls: s.state === 'waiting' ? 'ac' : '' };
}

/** Session tree (ag-chat left panel): hub children and each agent's own sub-agents nested. */
export function SessionTree({
  sessions,
  selected,
  perms,
  onSelect,
  onNew,
}: {
  sessions: SessionSummary[];
  selected: string | null;
  perms: PermissionRequest[];
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  const ids = new Set(sessions.map((s) => s.id));
  const sorted = [...sessions].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const tags = useMemo(() => sameTitleTags(sorted), [sorted]);
  const kids = (id: string) => sorted.filter((s) => s.parentId === id);
  const roots = sorted.filter((s) => !s.parentId || !ids.has(s.parentId));
  const row = (s: SessionSummary) => {
    const waiting = perms.some((p) => p.sessionId === s.id);
    const sub = subLine(
      s,
      waiting,
      sorted.find((p) => p.id === s.parentId),
    );
    const children = kids(s.id);
    return (
      <div key={s.id} style={{ display: 'contents' }}>
        <button
          type="button"
          className={`ses${s.id === selected ? ' on' : ''}`}
          onClick={() => onSelect(s.id)}
          data-testid="session-row"
        >
          <span className={`dot ${waiting ? 'wait' : stateDot(s.state)}`} />
          <Avatar provider={s.provider} />
          <div className="tx">
            <div className="tt" title={tags.has(s.id) ? `${s.title} · ${tags.get(s.id)}` : s.title}>
              {s.title}
              {tags.has(s.id) && <span className="t3 ag-tt-tag"> · {tags.get(s.id)}</span>}
            </div>
            <div className={`st ${sub.cls}`}>{sub.text}</div>
          </div>
          {s.mode === 'yolo' ? <YoloTag /> : <span />}
        </button>
        {children.length > 0 && <div className="kids">{children.map(row)}</div>}
      </div>
    );
  };
  return (
    <aside className="panel side" data-testid="session-tree">
      <div className="ph">
        <span className="cap">Sessions</span>
        <span className="sp" />
        <button type="button" className="btn icon sm ghost" title="New session (⌘N)" onClick={onNew}>
          <Icon name="plus" />
        </button>
      </div>
      <div className="fill">
        {roots.length === 0 ? (
          <div className="empty" style={{ gap: 6 }}>
            <span className="t3 sm">No sessions yet</span>
          </div>
        ) : (
          <div className="list scroll">{roots.map(row)}</div>
        )}
      </div>
    </aside>
  );
}

/** Collapsed icon rail for narrow windows (sh-narrow): dots still show state. */
export function SessionRail({
  sessions,
  selected,
  perms,
  onSelect,
  onNew,
}: {
  sessions: SessionSummary[];
  selected: string | null;
  perms: PermissionRequest[];
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  return (
    <aside className="panel irail" data-testid="session-rail">
      <span className="btn icon ghost" title="Sessions">
        <Icon name="side" />
      </span>
      {treeOrder(sessions).map(({ s }) => {
        const waiting = perms.some((p) => p.sessionId === s.id);
        return (
          <button
            type="button"
            key={s.id}
            className={`ib${s.id === selected ? ' on' : ''}`}
            title={s.title}
            onClick={() => onSelect(s.id)}
          >
            <Avatar provider={s.provider} />
            <span className={`dot ${waiting ? 'wait' : stateDot(s.state)}`} />
          </button>
        );
      })}
      <span className="sp" />
      <button type="button" className="btn icon ghost" title="New session" onClick={onNew}>
        <Icon name="plus" />
      </button>
    </aside>
  );
}

/**
 * Sessions that share a title (two "Permission kinds", a handoff) get a short tag made of what differs
 * among them: the agent, then the worktree, and "#2", "#3" (start order) where that still collides.
 */
export function sameTitleTags(sessions: SessionSummary[]): Map<string, string> {
  const out = new Map<string, string>();
  const groups = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    const k = s.title.trim().toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const agent = (s: SessionSummary) => PROVIDERS[s.provider].label;
  const wt = (s: SessionSummary) => s.worktreePath.split(/[\\/]/).pop() ?? '';
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const parts = [agent, wt].filter((f) => new Set(g.map(f)).size > 1);
    const base = new Map(g.map((s) => [s.id, parts.map((f) => f(s)).join(' · ')]));
    const seen = new Map<string, number>();
    for (const s of g) {
      const b = base.get(s.id) ?? '';
      const n = (seen.get(b) ?? 0) + 1;
      seen.set(b, n);
      const tag = n > 1 ? [b, `#${n}`].filter(Boolean).join(' ') : b;
      if (tag) out.set(s.id, tag);
    }
  }
  return out;
}
