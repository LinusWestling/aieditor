import type { SessionSummary } from '@aieditor/shared';
import { useMemo } from 'react';
import { useSessions } from '../../domains/sessions/data.ts';
import { useApp } from '../../state/app.tsx';

/**
 * Phone-shaped views over the domain stores (domains/<domain>/data.ts). Everything else the phone reads
 * comes from the domain hooks directly.
 */

/** Sessions of the open repository (all of them without one), oldest first. */
export function useRepoSessions(): SessionSummary[] {
  const { repo } = useApp();
  const { list } = useSessions();
  const repoId = repo?.id;
  return useMemo(() => (repoId ? list.filter((s) => s.repoId === repoId) : list), [list, repoId]);
}
