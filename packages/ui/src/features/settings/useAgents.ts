import type { AgentBackendInfo } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { isNotImplemented, useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';
import { onAgents, publishAgents } from '../agents/agentsSync.ts';

/**
 * `agents.list` (W2). Before it lands the daemon answers not_implemented: callers then fall back to static facts.
 * `recheck()` re-probes the CLIs (`refresh: true`) and returns what they now report.
 */
export function useAgents(): {
  agents: AgentBackendInfo[] | undefined;
  pending: boolean;
  reload: () => void;
  recheck: () => Promise<AgentBackendInfo[]>;
} {
  const { api } = useApp();
  const r = useRpc('agents.list', {});
  const [fresh, setFresh] = useState<AgentBackendInfo[] | undefined>();
  const recheck = useCallback(async () => {
    const list = await api.call('agents.list', { refresh: true });
    publishAgents(list);
    return list;
  }, [api]);
  useEffect(() => onAgents(setFresh), []);
  return {
    agents: fresh ?? (r.error && isNotImplemented(r.error) ? undefined : r.data),
    pending: r.loading,
    reload: () => {
      setFresh(undefined);
      r.reload();
    },
    recheck,
  };
}
