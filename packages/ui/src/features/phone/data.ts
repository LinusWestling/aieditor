import type {
  ApprovalMode,
  ChatItem,
  PermissionRequest,
  ProviderUsage,
  SessionState,
  SessionSummary,
  Settings,
  SpawnRequest,
} from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';

/** Live data for the phone views: RPC once, then events. */

export function useSessions(): { list: SessionSummary[]; reload: () => void } {
  const { repo } = useApp();
  const rpc = useRpc('session.list', repo ? { repoId: repo.id } : {});
  const [list, setList] = useState<SessionSummary[]>([]);
  useEffect(() => {
    if (rpc.data) setList(rpc.data);
  }, [rpc.data]);
  const upsert = (s: SessionSummary) => {
    if (repo && s.repoId !== repo.id) return;
    setList((cur) =>
      [s, ...cur.filter((x) => x.id !== s.id)].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    );
  };
  useEvent('session.created', upsert);
  useEvent('session.updated', upsert);
  useEvent('session.removed', (r) => setList((cur) => cur.filter((x) => x.id !== r.sessionId)));
  return { list, reload: rpc.reload };
}

export function usePermissions(): PermissionRequest[] {
  const rpc = useRpc('permission.list', {});
  const [list, setList] = useState<PermissionRequest[]>([]);
  useEffect(() => {
    if (rpc.data) setList(rpc.data);
  }, [rpc.data]);
  useEvent('permission.requested', (p) => setList((cur) => [...cur.filter((x) => x.id !== p.id), p]));
  useEvent('permission.resolved', (r) => setList((cur) => cur.filter((x) => x.id !== r.requestId)));
  return list;
}

export function useSpawns(): SpawnRequest[] {
  const rpc = useRpc('hub.spawn.list', {});
  const [list, setList] = useState<SpawnRequest[]>([]);
  useEffect(() => {
    if (rpc.data) setList(rpc.data);
  }, [rpc.data]);
  useEvent('hub.spawnRequested', (p) => setList((cur) => [...cur.filter((x) => x.id !== p.id), p]));
  useEvent('hub.spawnResolved', (r) => setList((cur) => cur.filter((x) => x.id !== r.requestId)));
  return list;
}

export function useSession(id: string): { summary: SessionSummary | null; items: ChatItem[]; error?: Error } {
  const rpc = useRpc('session.get', { sessionId: id });
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [items, setItems] = useState<ChatItem[]>([]);
  useEffect(() => {
    if (!rpc.data) return;
    setSummary(rpc.data.summary);
    setItems(rpc.data.items);
  }, [rpc.data]);
  useEvent('session.updated', (s) => s.id === id && setSummary(s));
  useEvent('session.item', (e) => {
    if (e.sessionId !== id) return;
    setItems((cur) => {
      const i = cur.findIndex((x) => x.id === e.item.id);
      if (i < 0) return [...cur, e.item];
      const next = cur.slice();
      next[i] = e.item;
      return next;
    });
  });
  return { summary, items, error: rpc.error };
}

/** The computer's settings (new-session defaults), kept live. */
export function useSettings(): Settings | undefined {
  const rpc = useRpc('settings.get', {});
  const [settings, setSettings] = useState<Settings | undefined>();
  useEffect(() => {
    if (rpc.data) setSettings(rpc.data);
  }, [rpc.data]);
  useEvent('settings.changed', setSettings);
  return settings;
}

export function useUsage(): ProviderUsage[] {
  const rpc = useRpc('usage.snapshot', {});
  const [list, setList] = useState<ProviderUsage[]>([]);
  useEffect(() => {
    if (rpc.data) setList(rpc.data);
  }, [rpc.data]);
  useEvent('usage.updated', (u) =>
    setList((cur) => [...cur.filter((x) => x.provider !== u.provider || x.backend !== u.backend), u]),
  );
  return list;
}

export const MODES: Record<ApprovalMode, [icon: string, label: string, help: string, chip: string]> = {
  ask: ['shield', 'Ask all', 'Asks before every edit, command and fetch', 'Ask'],
  'accept-edits': [
    'edit',
    'Accept edits',
    'Edits apply (revertible). Commands, network and anything outside the repo ask',
    'Edits',
  ],
  plan: ['read', 'Plan', 'Reads and proposes a plan. Changes nothing', 'Plan'],
  yolo: ['bolt', 'Yolo', 'No prompts at all: edits, commands, network', 'Yolo'],
};

export const stateDot = (s: SessionState, waiting: boolean): string =>
  waiting || s === 'waiting'
    ? 'wait'
    : s === 'running' || s === 'starting'
      ? 'run'
      : s === 'done'
        ? 'done'
        : s === 'error'
          ? 'err'
          : 'idle';

export const shortPath = (p: string): string => p.split('/').slice(-2).join('/');
