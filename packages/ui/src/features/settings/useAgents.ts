import type { AgentBackendInfo } from '@aieditor/shared';
import { useAgents as useDomainAgents } from '../../domains/agents/data.ts';

/**
 * `agents.list` (W2) in the shape Settings and onboarding use. Before it lands the daemon answers
 * not_implemented: `agents` stays undefined and callers fall back to static facts.
 * `recheck()` re-probes the CLIs (`refresh: true`) and returns what they now report.
 */
export function useAgents(): {
  agents: AgentBackendInfo[] | undefined;
  pending: boolean;
  reload: () => void;
  recheck: () => Promise<AgentBackendInfo[]>;
} {
  const { agents, loading, loaded, reload, recheck } = useDomainAgents();
  return {
    agents,
    pending: loading || !loaded,
    reload: () => void reload().catch(() => {}),
    recheck,
  };
}
