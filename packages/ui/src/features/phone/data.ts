import type {
  ApprovalMode,
  ChatItem,
  ProviderUsage,
  SessionState,
  SessionSummary,
  Settings,
} from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import {
  useSessions as useAllSessions,
  usePermissions,
  useSpawnRequests,
  useTranscript,
} from '../../domains/sessions/data.ts';
import {
  MODES as DOMAIN_MODES,
  stateDot as domainStateDot,
  MODE_ORDER,
} from '../../domains/sessions/logic.ts';
import { useSettings as useDomainSettings } from '../../domains/settings/data.ts';
import { useApp } from '../../state/app.tsx';

/** Live data for the phone views: thin wrappers over the domain stores (domains/<domain>/data.ts). */

/** Sessions of the open repository (all of them without one), oldest first. */
export function useSessions(): { list: SessionSummary[]; reload: () => void } {
  const { repo } = useApp();
  const { list: all, reload } = useAllSessions();
  const repoId = repo?.id;
  const list = useMemo(() => (repoId ? all.filter((s) => s.repoId === repoId) : all), [all, repoId]);
  return { list, reload: () => void reload().catch(() => {}) };
}

export { usePermissions };

export const useSpawns = () => useSpawnRequests();

export function useSession(id: string): { summary: SessionSummary | null; items: ChatItem[]; error?: Error } {
  const { items, error } = useTranscript(id);
  const { list } = useAllSessions();
  const summary = useMemo(() => list.find((s) => s.id === id) ?? null, [list, id]);
  return { summary, items, error: error ?? undefined };
}

/** The computer's settings (new-session defaults), kept live. */
export function useSettings(): Settings | undefined {
  return useDomainSettings().settings;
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

/** The domain's MODES as the phone's tuples: [icon, label, help, chip]. */
export const MODES = Object.fromEntries(
  MODE_ORDER.map((m) => [
    m,
    [DOMAIN_MODES[m].icon, DOMAIN_MODES[m].label, DOMAIN_MODES[m].desc, DOMAIN_MODES[m].short],
  ]),
) as Record<ApprovalMode, [icon: string, label: string, help: string, chip: string]>;

/** The domain's stateDot; the phone shows a stopped session as idle (the desktop shows it as done). */
export const stateDot = (s: SessionState, waiting: boolean): string =>
  s === 'stopped' && !waiting ? 'idle' : domainStateDot(s, waiting);

export const shortPath = (p: string): string => p.split('/').slice(-2).join('/');
