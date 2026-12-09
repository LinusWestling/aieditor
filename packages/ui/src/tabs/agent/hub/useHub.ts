import type { ChatItem, SessionSummary, SpawnRequest } from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { useEvent, useRpc } from '../../../api/hooks.ts';

/** Open spawn approval requests (ag-spawn), live: added on `hub.spawnRequested`, removed on `hub.spawnResolved`. */
export function useSpawnRequests(parentSessionId?: string): SpawnRequest[] {
  const rpc = useRpc('hub.spawn.list', {});
  const [reqs, setReqs] = useState<SpawnRequest[]>([]);
  useEffect(() => {
    if (rpc.data) setReqs(rpc.data);
  }, [rpc.data]);
  useEvent('hub.spawnRequested', (r) =>
    setReqs((cur) =>
      cur.some((x) => x.id === r.id) ? cur.map((x) => (x.id === r.id ? r : x)) : [...cur, r],
    ),
  );
  useEvent('hub.spawnResolved', (r) => setReqs((cur) => cur.filter((x) => x.id !== r.requestId)));
  return useMemo(
    () => (parentSessionId ? reqs.filter((r) => r.parentSessionId === parentSessionId) : reqs),
    [reqs, parentSessionId],
  );
}

/** Sessions of a repo, kept live from session events. */
export function useRepoSessions(repoId: string | undefined): SessionSummary[] {
  const rpc = useRpc('session.list', repoId ? { repoId } : null);
  const [list, setList] = useState<SessionSummary[]>([]);
  useEffect(() => {
    if (rpc.data) setList(rpc.data);
  }, [rpc.data]);
  const upsert = (s: SessionSummary) =>
    s.repoId === repoId &&
    setList((cur) =>
      cur.some((x) => x.id === s.id) ? cur.map((x) => (x.id === s.id ? s : x)) : [...cur, s],
    );
  useEvent('session.created', upsert);
  useEvent('session.updated', upsert);
  useEvent('session.removed', ({ sessionId }) => setList((cur) => cur.filter((x) => x.id !== sessionId)));
  return list;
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
