import type {
  AgentBackendInfo,
  ApprovalMode,
  BackendId,
  ModelOption,
  SessionState,
  SessionSummary,
} from '@aieditor/shared';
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

/** Close a modal on Escape. */
export function useEscape(onEscape: () => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onEscape();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onEscape]);
}

/** Ask the settings surface to open a section; false when nothing listens (then say where it is). */
export function openSettings(section: 'approvals'): boolean {
  const detail = { section, accepted: false };
  window.dispatchEvent(new CustomEvent('app:open-settings', { detail }));
  return detail.accepted;
}

/** Tree order: roots by creation, each followed by its children (recursively). */
export function treeOrder(list: SessionSummary[]): Array<{ s: SessionSummary; depth: number }> {
  const ids = new Set(list.map((s) => s.id));
  const kids = new Map<string, SessionSummary[]>();
  const roots: SessionSummary[] = [];
  for (const s of [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (s.parentId && ids.has(s.parentId)) kids.set(s.parentId, [...(kids.get(s.parentId) ?? []), s]);
    else roots.push(s);
  }
  const out: Array<{ s: SessionSummary; depth: number }> = [];
  const walk = (s: SessionSummary, depth: number) => {
    out.push({ s, depth });
    for (const k of kids.get(s.id) ?? []) walk(k, depth + 1);
  };
  for (const r of roots) walk(r, 0);
  return out;
}

export const stateDot = (s: SessionState): string =>
  ({
    starting: 'run',
    running: 'run',
    waiting: 'wait',
    idle: 'idle',
    done: 'done',
    error: 'err',
    stopped: 'done',
  })[s];

export const isBusy = (s: SessionState) => s === 'running' || s === 'starting' || s === 'waiting';

export const MODES: Record<ApprovalMode, { icon: string; label: string; desc: string; short: string }> = {
  ask: { icon: 'shield', label: 'Ask all', desc: 'Asks before every edit, command and fetch', short: 'Ask' },
  'accept-edits': {
    icon: 'edit',
    label: 'Accept edits',
    desc: 'Edits apply (revertible). Commands, network and anything outside the repo ask',
    short: 'Edits',
  },
  plan: { icon: 'read', label: 'Plan', desc: 'Reads and proposes a plan. Changes nothing', short: 'Plan' },
  yolo: { icon: 'bolt', label: 'Yolo', desc: 'No prompts at all: edits, commands, network', short: 'Yolo' },
};
export const MODE_ORDER: ApprovalMode[] = ['ask', 'accept-edits', 'plan', 'yolo'];

/** Matches a media query, e.g. the narrow-window rail (sh-narrow). */
export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    on();
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}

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
