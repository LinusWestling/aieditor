import type { AgentBackendInfo, BackendId, ModelOption, SessionSummary } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { useAgents as useDomainAgents } from '../../domains/agents/data.ts';
import { useSessions } from '../../domains/sessions/data.ts';
import { recheckOnFocus } from '../../features/agents/agentsSync.ts';
import { useApp } from '../../state/app.tsx';

/**
 * Every session of every repository, kept current by the session.* events. The sidebar filters it to the
 * active repository or shows all of it (scope), so switching scope or repository needs no new request.
 */
export function useSessionList(): { list: SessionSummary[]; loaded: boolean } {
  const { list, loaded } = useSessions();
  return { list, loaded };
}

// Moved to the domain data layer; re-exported until the call sites import them from there.
export { usePermissions, useTranscript } from '../../domains/sessions/data.ts';
export { useDefaultMode } from '../../domains/settings/data.ts';

/**
 * agents.list in the shape the agent tab uses: `agents` is null while loading and [] when the first load
 * failed; `reload(true)` re-probes the CLIs.
 */
export function useAgents(): {
  agents: AgentBackendInfo[] | null;
  byBackend: Map<BackendId, AgentBackendInfo>;
  reload: (refresh?: boolean) => Promise<AgentBackendInfo[]>;
} {
  const { conn } = useApp();
  const { agents, byBackend, error, reload, recheck } = useDomainAgents();
  const load = useCallback((refresh = false) => (refresh ? recheck() : reload()), [recheck, reload]);
  // Signed in from a browser or another terminal: show it when the window comes back.
  useEffect(() => (conn === 'open' ? recheckOnFocus(recheck) : undefined), [conn, recheck]);
  return { agents: agents ?? (error ? [] : null), byBackend, reload: load };
}

// Generic hooks live in the kit; re-exported until the call sites import them from there.
export { useEscape } from '../../design/hooks/useEscape.ts';
export { useMedia } from '../../design/hooks/useMedia.ts';

/** Ask the settings surface to open a section; false when nothing listens (then say where it is). */
export function openSettings(section: 'approvals'): boolean {
  const detail = { section, accepted: false };
  window.dispatchEvent(new CustomEvent('app:open-settings', { detail }));
  return detail.accepted;
}

// Pure sessions logic lives in the domain; re-exported until the call sites import it from there.
export { isBusy, MODE_ORDER, MODES, stateDot, treeOrder } from '../../domains/sessions/logic.ts';

/* Model lists per backend: seeded from agents.list, else asked once (agents.models may start the CLI once). */
const modelCache = new Map<BackendId, ModelOption[]>();
const modelAsks = new Map<BackendId, Promise<ModelOption[]>>();

/** The models a backend offers; `null` while unknown. Pass `enabled: false` to wait (e.g. until hovered). */
export function useModels(info: AgentBackendInfo | undefined, enabled = true): ModelOption[] | null {
  const { api } = useApp();
  const backend = info?.backend;
  const seeded = info?.models;
  const [list, setList] = useState<ModelOption[] | null>(() =>
    backend ? (modelCache.get(backend) ?? seeded ?? null) : null,
  );
  useEffect(() => {
    if (!backend) return setList(null);
    const known = modelCache.get(backend) ?? seeded;
    if (known) {
      modelCache.set(backend, known);
      return setList(known);
    }
    setList(null);
    if (!enabled || !info?.installed) return;
    let live = true;
    let ask = modelAsks.get(backend);
    if (!ask) {
      ask = api.call('agents.models', { backend }).then((m) => {
        if (m.length) modelCache.set(backend, m);
        return m;
      });
      ask.finally(() => modelAsks.delete(backend)).catch(() => {});
      modelAsks.set(backend, ask);
    }
    ask.then(
      (m) => live && setList(m),
      () => live && setList([]),
    );
    return () => {
      live = false;
    };
  }, [api, backend, seeded, enabled, info?.installed]);
  return list;
}
