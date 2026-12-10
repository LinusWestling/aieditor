import {
  type AgentBackendInfo,
  type ApprovalMode,
  type BackendId,
  type ChatItem,
  DEFAULT_APPROVAL_MODE,
  type ModelOption,
  type PermissionRequest,
  resolveDefaultMode,
  type SessionState,
  type SessionSummary,
} from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { onAgents, publishAgents, recheckOnFocus } from '../../features/agents/agentsSync.ts';
import { useApp } from '../../state/app.tsx';

/**
 * Every session of every repository, kept current by the session.* events. The sidebar filters it to the
 * active repository or shows all of it (scope), so switching scope or repository needs no new request.
 */
export function useSessionList() {
  const { api, conn } = useApp();
  const [list, setList] = useState<SessionSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('session.list', {}).then(
      (l) => {
        if (!live) return;
        setList(l);
        setLoaded(true);
      },
      () => live && setLoaded(true),
    );
    return () => {
      live = false;
    };
  }, [api, conn]);
  useEvent('session.created', (s) => setList((l) => [...l.filter((x) => x.id !== s.id), s]));
  useEvent('session.updated', (s) => setList((l) => l.map((x) => (x.id === s.id ? s : x))));
  useEvent('session.removed', ({ sessionId }) => setList((l) => l.filter((x) => x.id !== sessionId)));
  return { list, loaded };
}

/** Transcript of one session: session.get + session.item events. */
export function useTranscript(sessionId: string | null) {
  const { api, conn } = useApp();
  const [items, setItems] = useState<ChatItem[]>([]);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    setItems([]);
    setError(null);
    if (!sessionId || conn !== 'open') return;
    let live = true;
    api.call('session.get', { sessionId }).then(
      (r) => live && setItems(r.items),
      (e: Error) => live && setError(e),
    );
    return () => {
      live = false;
    };
  }, [api, conn, sessionId]);
  useEvent('session.item', (ev) => {
    if (ev.sessionId !== sessionId) return;
    setItems((cur) => {
      const i = cur.findIndex((x) => x.id === ev.item.id);
      if (i >= 0) {
        const next = cur.slice();
        next[i] = ev.item;
        return next;
      }
      return [...cur, ev.item];
    });
  });
  return { items, error };
}

/** Pending permission requests (all sessions), kept live. */
export function usePermissions() {
  const { api, conn } = useApp();
  const [perms, setPerms] = useState<PermissionRequest[]>([]);
  useEffect(() => {
    if (conn !== 'open') return;
    let live = true;
    api.call('permission.list', {}).then(
      (p) => live && setPerms(p),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, conn]);
  useEvent('permission.requested', (p) => setPerms((l) => [...l.filter((x) => x.id !== p.id), p]));
  useEvent('permission.resolved', (r) => setPerms((l) => l.filter((x) => x.id !== r.requestId)));
  return perms;
}

/** agents.list with an explicit refresh (re-probe). */
export function useAgents() {
  const { api, conn } = useApp();
  const [agents, setAgents] = useState<AgentBackendInfo[] | null>(null);
  const load = useCallback(
    (refresh = false) =>
      api.call('agents.list', refresh ? { refresh: true } : {}).then((a) => {
        if (refresh) publishAgents(a);
        else setAgents(a);
        return a;
      }),
    [api],
  );
  useEffect(() => {
    if (conn === 'open') load().catch(() => setAgents([]));
  }, [conn, load]);
  useEffect(() => onAgents(setAgents), []);
  // Signed in from a browser or another terminal: show it when the window comes back.
  useEffect(() => (conn === 'open' ? recheckOnFocus(() => load(true)) : undefined), [conn, load]);
  const byBackend = useMemo(() => {
    const m = new Map<BackendId, AgentBackendInfo>();
    for (const a of agents ?? []) m.set(a.backend, a);
    return m;
  }, [agents]);
  return { agents, byBackend, reload: load };
}

type ModeSettings = Parameters<typeof resolveDefaultMode>[0];

/**
 * Default approval mode for new sessions (Settings → Approvals), kept live. With a backend it is that
 * backend's own default, else its provider's, else the app default (D34).
 */
export function useDefaultMode(backend?: BackendId): ApprovalMode {
  const { api, conn } = useApp();
  const [s, setS] = useState<ModeSettings>({
    defaultMode: DEFAULT_APPROVAL_MODE,
    perProviderMode: {},
    backends: {},
  });
  useEffect(() => {
    if (conn !== 'open') return;
    api
      .call('settings.get', {})
      .then(setS)
      .catch(() => {});
  }, [api, conn]);
  useEvent('settings.changed', setS);
  return backend ? resolveDefaultMode(s, backend) : s.defaultMode;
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
