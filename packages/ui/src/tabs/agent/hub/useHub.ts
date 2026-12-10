import type { ChatItem, SessionSummary } from '@aieditor/shared';
import { useMemo } from 'react';
import { useSessions } from '../../../domains/sessions/data.ts';

/** Open spawn approval requests (ag-spawn), live. Moved to the sessions domain; re-exported here. */
export { useSpawnRequests } from '../../../domains/sessions/data.ts';

/** Sessions of a repo, kept live from session events (none without a repo). */
export function useRepoSessions(repoId: string | undefined): SessionSummary[] {
  const { list } = useSessions();
  return useMemo(() => (repoId ? list.filter((s) => s.repoId === repoId) : []), [list, repoId]);
}

const LIVE = new Set(['starting', 'running', 'waiting', 'idle']);
/**
 * Children of a session started through the hub that still count against its limit, like the
 * daemon counts them: a child that reported back and is idle has finished. `reported` holds the
 * ids of children whose REPORT is in the parent's chat.
 */
export const liveHubChildren = (all: SessionSummary[], parentId: string, reported?: ReadonlySet<string>) =>
  all.filter(
    (s) =>
      s.parentId === parentId &&
      s.origin === 'hub' &&
      LIVE.has(s.state) &&
      !(s.state === 'idle' && reported?.has(s.id)),
  );

/** Ids of the children that reported back in this chat. */
export const reportedChildren = (items: ChatItem[], parentId: string): Set<string> =>
  new Set(
    items
      .filter((i) => i.kind === 'hub' && i.direction === 'report' && i.toSessionId === parentId)
      .map((i) => (i as Extract<ChatItem, { kind: 'hub' }>).fromSessionId),
  );
