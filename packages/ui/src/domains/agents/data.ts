import type { AgentBackendInfo, BackendId } from '@aieditor/shared';
import { useCallback, useMemo } from 'react';
import { createLiveValue, useLiveValue } from '../../api/live.ts';
import { useApp } from '../../state/app.tsx';

/**
 * `agents.list`, one shared store: a re-check anywhere (Settings, profile menu, sign-in polling, window
 * focus) updates every list at once.
 */
export const agentStore = createLiveValue({ method: 'agents.list', params: {} });

export interface Agents {
  /** undefined until the first answer (and after a failed first load: see `error`). */
  agents: AgentBackendInfo[] | undefined;
  byBackend: Map<BackendId, AgentBackendInfo>;
  loaded: boolean;
  loading: boolean;
  error: Error | undefined;
  /** Ask again (cached probe results). */
  reload: () => Promise<AgentBackendInfo[]>;
  /** Re-probe the CLIs (`refresh: true`) and return what they now report. */
  recheck: () => Promise<AgentBackendInfo[]>;
}

export function useAgents(): Agents {
  const { api } = useApp();
  const { value, loaded, loading, error, reload, set } = useLiveValue(agentStore);
  const recheck = useCallback(async () => {
    const list = await api.call('agents.list', { refresh: true });
    set(list);
    return list;
  }, [api, set]);
  const byBackend = useMemo(() => {
    const m = new Map<BackendId, AgentBackendInfo>();
    for (const a of value ?? []) m.set(a.backend, a);
    return m;
  }, [value]);
  return { agents: value, byBackend, loaded, loading, error, reload, recheck };
}
