import type { PermissionRequest, SessionSummary } from '@aieditor/shared';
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
            <div className="tt">{s.title}</div>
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
