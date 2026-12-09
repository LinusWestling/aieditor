import type { AgentBackendInfo } from '@aieditor/shared';
import { isNotImplemented, useRpc } from '../../api/hooks.ts';

/** `agents.list` (W2). Before it lands the daemon answers not_implemented: callers then fall back to static facts. */
export function useAgents(): {
  agents: AgentBackendInfo[] | undefined;
  pending: boolean;
  reload: () => void;
} {
  const r = useRpc('agents.list', {});
  return {
    agents: r.error && isNotImplemented(r.error) ? undefined : r.data,
    pending: r.loading,
    reload: r.reload,
  };
}
