import type { AgentBackendInfo, BackendId, ModelOption, ProviderId } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiClient } from '../../api/client.ts';
import { createLiveValue, useLiveValue } from '../../api/live.ts';
import { useApp } from '../../state/app.tsx';
import { recheckOnFocus } from './agentsSync.ts';
import { mergeModelLists } from './logic.ts';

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

/**
 * agents.list in the shape the agent tab and spawn cards use: `agents` is null while loading and [] when the
 * first load failed; `reload(true)` re-probes the CLIs. Re-checks when the window regains focus.
 */
export function useAgentList(): {
  agents: AgentBackendInfo[] | null;
  byBackend: Map<BackendId, AgentBackendInfo>;
  reload: (refresh?: boolean) => Promise<AgentBackendInfo[]>;
} {
  const { conn } = useApp();
  const { agents, byBackend, error, reload, recheck } = useAgents();
  const load = useCallback((refresh = false) => (refresh ? recheck() : reload()), [recheck, reload]);
  // Signed in from a browser or another terminal: show it when the window comes back.
  useEffect(() => (conn === 'open' ? recheckOnFocus(recheck) : undefined), [conn, recheck]);
  return { agents: agents ?? (error ? [] : null), byBackend, reload: load };
}

/**
 * `agents.list` (W2) in the shape Settings and onboarding use. Before it lands the daemon answers
 * not_implemented: `agents` stays undefined and callers fall back to static facts.
 * `recheck()` re-probes the CLIs (`refresh: true`) and returns what they now report.
 */
export function useAgentStatus(): {
  agents: AgentBackendInfo[] | undefined;
  pending: boolean;
  reload: () => void;
  recheck: () => Promise<AgentBackendInfo[]>;
} {
  const { agents, loading, loaded, reload, recheck } = useAgents();
  return {
    agents,
    pending: loading || !loaded,
    reload: () => void reload().catch(() => {}),
    recheck,
  };
}

/* Model lists per backend: seeded from agents.list, else asked once (agents.models may start the CLI once). */
const modelCache = new Map<BackendId, ModelOption[]>();
const modelAsks = new Map<BackendId, Promise<ModelOption[]>>();

function askModels(api: ApiClient, backend: BackendId): Promise<ModelOption[]> {
  const pending = modelAsks.get(backend);
  if (pending) return pending;
  const ask = api
    .call('agents.models', { backend })
    .then((models) => {
      if (models.length) modelCache.set(backend, models);
      return models;
    })
    .finally(() => modelAsks.delete(backend));
  modelAsks.set(backend, ask);
  return ask;
}

/** The models a backend offers; `null` while unknown. Pass `enabled: false` to wait (e.g. until hovered). */
export function useModels(info: AgentBackendInfo | undefined, enabled = true): ModelOption[] | null {
  const { api } = useApp();
  const backend = info?.backend;
  const seeded = info?.models;
  const [list, setList] = useState<ModelOption[] | null>(() =>
    backend ? (seeded ?? modelCache.get(backend) ?? null) : null,
  );
  useEffect(() => {
    if (!backend) return setList(null);
    const known = seeded ?? modelCache.get(backend);
    if (known) {
      modelCache.set(backend, known);
      return setList(known);
    }
    setList(null);
    if (!enabled || !info?.installed) return;
    let live = true;
    askModels(api, backend).then(
      (m) => live && setList(m),
      () => live && setList([]),
    );
    return () => {
      live = false;
    };
  }, [api, backend, seeded, enabled, info?.installed]);
  return list;
}

/** The union of the models offered by a provider's installed backends. */
export function useProviderModels(provider: ProviderId): ModelOption[] | null {
  const { api } = useApp();
  const { agents, error } = useAgents();
  const backends = useMemo(
    () => agents?.filter((info) => info.provider === provider && info.installed),
    [agents, provider],
  );
  const [result, setResult] = useState<{ backends: AgentBackendInfo[]; models: ModelOption[] }>();

  useEffect(() => {
    if (!backends) return;
    let live = true;
    const lists = backends.map(
      ({ backend, models }) => models ?? modelCache.get(backend) ?? askModels(api, backend).catch(() => []),
    );
    void Promise.all(lists).then((lists) => {
      if (live) setResult({ backends, models: mergeModelLists(lists) });
    });
    return () => {
      live = false;
    };
  }, [api, backends]);

  if (result && result.backends === backends) return result.models;
  return error && !backends ? [] : null;
}
