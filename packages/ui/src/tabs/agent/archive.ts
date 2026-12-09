import type { SessionState, SessionSummary } from '@aieditor/shared';

/** States in which a session still has work going on (archiving it stops the CLI). */
const BUSY: ReadonlySet<SessionState> = new Set(['starting', 'running', 'waiting']);
export const isLive = (s: Pick<SessionSummary, 'state'>) => BUSY.has(s.state);

/**
 * Split the session list for the tree: `active` keeps the normal tree (an active session whose
 * parent is archived becomes a root there); `archived` is the flat set for the Archived group,
 * which nests by parent among themselves. Order is kept.
 */
export function groupArchived(sessions: SessionSummary[]): {
  active: SessionSummary[];
  archived: SessionSummary[];
} {
  const active: SessionSummary[] = [];
  const archived: SessionSummary[] = [];
  for (const s of sessions) (s.archived ? archived : active).push(s);
  return { active, archived };
}

/** Every non-archived descendant of `id`, depth first. */
export function descendants(sessions: SessionSummary[], id: string): SessionSummary[] {
  const out: SessionSummary[] = [];
  const walk = (p: string) => {
    for (const c of sessions) {
      if (c.parentId === p && !c.archived) {
        out.push(c);
        walk(c.id);
      }
    }
  };
  walk(id);
  return out;
}

/**
 * Direct children of `id` that are finished (idle, done, error, stopped) with nothing still
 * running beneath them: what "Archive finished (N)" puts away. Never touches running work.
 */
export function finishedChildren(sessions: SessionSummary[], id: string): SessionSummary[] {
  return sessions.filter(
    (c) => c.parentId === id && !c.archived && !isLive(c) && !descendants(sessions, c.id).some(isLive),
  );
}

/** Sessions that archiving `s` would stop (itself and its children), for the confirmation. */
export function liveInSubtree(sessions: SessionSummary[], s: SessionSummary): SessionSummary[] {
  return [s, ...descendants(sessions, s.id)].filter(isLive);
}
