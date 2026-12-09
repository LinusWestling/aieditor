import type { GitOpResult, GitStatus, PreviewItem } from '@aieditor/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { type TabId, useApp } from '../../state/app.tsx';
import { Chat, NewSession, SessionList } from './AgentViews.tsx';
import { usePermissions, useSessions, useSpawns } from './data.ts';
import { DevPage, PreviewHome, ViewPage } from './PreviewViews.tsx';
import { ProfilePage } from './ProfilePage.tsx';
import { branchLine, ChangesPage, CommitPage, FileDiffPage } from './ReviewViews.tsx';

type Route =
  | { v: 'home' }
  | { v: 'chat'; id: string; req?: string }
  | { v: 'new'; prompt?: string }
  | { v: 'profile' }
  | { v: 'file'; path: string }
  | { v: 'commit' }
  | { v: 'view'; item: PreviewItem }
  | { v: 'dev' };

export interface PhoneNav {
  chat(id: string, replace?: boolean): void;
  newSession(prompt?: string): void;
  diffFile(path: string, replace?: boolean): void;
  commit(): void;
  view(item: PreviewItem): void;
  dev(): void;
  profile(): void;
  back(): void;
  /** The profile button for page headers (top right, as on desktop). */
  me: ReactNode;
}

/** Deep link from a notification: `/?session=<id>[&req=<permission id>]`. */
function initialRoute(): { tab: TabId; route: Route } | null {
  const q = new URLSearchParams(location.search);
  const id = q.get('session');
  if (!id) return null;
  history.replaceState(null, '', '/');
  return { tab: 'agent', route: { v: 'chat', id, ...(q.get('req') ? { req: q.get('req') as string } : {}) } };
}

/** The paired phone: header + one of three tabs + bottom tab bar (D6). */
export function PhoneMain({ onUnpaired }: { onUnpaired: () => void }) {
  const { api, repo, setRepo, tab, setTab, labelOf } = useApp();
  const [stacks, setStacks] = useState<Record<TabId, Route[]>>(() => {
    const init = initialRoute();
    if (init) setTimeout(() => setTab(init.tab));
    return {
      agent: init ? [{ v: 'home' }, init.route] : [{ v: 'home' }],
      review: [{ v: 'home' }],
      preview: [{ v: 'home' }],
    };
  });
  const [result, setResult] = useState<GitOpResult | null>(null);
  const sessions = useSessions();
  const perms = usePermissions();
  const spawns = useSpawns();
  const statusRpc = useRpc('git.status', repo && repo.kind === 'repo' ? { repoId: repo.id } : null);
  const [status, setStatus] = useState<GitStatus | undefined>();
  useEffect(() => setStatus(statusRpc.data), [statusRpc.data]);
  useEvent('git.changed', (s) => s.repoId === repo?.id && setStatus(s));
  const recent = useRpc('repo.recent', {});

  // A tapped notification while the app is open (service worker → postMessage).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const on = (e: MessageEvent) => {
      const url = (e.data as { navigate?: string })?.navigate;
      if (!url) return;
      const q = new URL(url, location.origin).searchParams;
      const id = q.get('session');
      if (id) {
        setTab('agent');
        setStacks((s) => ({
          ...s,
          agent: [{ v: 'home' }, { v: 'chat', id, ...(q.get('req') ? { req: q.get('req') as string } : {}) }],
        }));
      }
    };
    navigator.serviceWorker.addEventListener('message', on);
    return () => navigator.serviceWorker.removeEventListener('message', on);
  }, [setTab]);

  const push = useCallback(
    (r: Route, replace = false, t: TabId = tab) =>
      setStacks((s) => ({ ...s, [t]: replace ? [...s[t].slice(0, -1), r] : [...s[t], r] })),
    [tab],
  );
  const back = useCallback(
    () => setStacks((s) => ({ ...s, [tab]: s[tab].length > 1 ? s[tab].slice(0, -1) : s[tab] })),
    [tab],
  );

  const me = (
    <button
      type="button"
      className="me-btn"
      style={{ ['--v' as string]: '0%', border: 0 }}
      onClick={() => push({ v: 'profile' })}
      aria-label="Account"
      data-testid="ph-me"
    >
      <span className="ring" />
      <span className="face">
        <Icon name="user" />
      </span>
    </button>
  );
  const nav: PhoneNav = {
    chat: (id, replace) => {
      if (tab !== 'agent') {
        setTab('agent');
        setStacks((s) => ({ ...s, agent: [{ v: 'home' }, { v: 'chat', id }] }));
      } else push({ v: 'chat', id }, replace);
    },
    newSession: (prompt) => {
      setTab('agent');
      setStacks((s) => ({ ...s, agent: [{ v: 'home' }, { v: 'new', ...(prompt ? { prompt } : {}) }] }));
    },
    diffFile: (path, replace) => {
      if (tab !== 'review') {
        setTab('review');
        setStacks((s) => ({ ...s, review: [{ v: 'home' }, { v: 'file', path }] }));
      } else push({ v: 'file', path }, replace);
    },
    commit: () => push({ v: 'commit' }),
    view: (item) => push({ v: 'view', item }),
    dev: () => push({ v: 'dev' }),
    profile: () => push({ v: 'profile' }),
    back,
    me,
  };

  const route = stacks[tab][stacks[tab].length - 1] as Route;
  const needs = perms.length + spawns.filter((r) => r.state !== 'queued').length;
  const changed = status?.entries.length ?? 0;
  const tabs: Array<[TabId, string, string, number]> = useMemo(
    () => [
      ['agent', 'agent', 'Agent', needs],
      ['review', 'commit', 'Review', changed],
      ['preview', 'eye', 'Preview', 0],
    ],
    [needs, changed],
  );
  const showTabs = route.v !== 'view';

  let page: ReactNode;
  if (route.v === 'profile') page = <ProfilePage nav={nav} onUnpaired={onUnpaired} />;
  else if (tab === 'agent') {
    if (route.v === 'chat')
      page = (
        <Chat
          key={route.id}
          sessionId={route.id}
          staleReq={route.req ?? null}
          perms={perms}
          sessions={sessions.list}
          nav={nav}
        />
      );
    else if (route.v === 'new') page = <NewSession nav={nav} initialPrompt={route.prompt} />;
    else
      page = (
        <>
          <div className="phd">
            <div className="grow" style={{ minWidth: 0 }}>
              <label className="ttl row" style={{ gap: 4, position: 'relative' }}>
                {repo ? labelOf(repo) : 'No repository'}
                <Icon name="cd" size="s" />
                <select
                  aria-label="Repository"
                  value={repo?.id ?? ''}
                  onChange={(e) => api.call('repo.get', { repoId: e.target.value }).then(setRepo, () => {})}
                  style={{ position: 'absolute', inset: 0, opacity: 0 }}
                >
                  {(recent.data ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {labelOf(r)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="t3 xs mono ell">
                {branchLine(status)}
                {changed ? ` · ${changed} changed` : ''}
              </div>
            </div>
            <button
              type="button"
              className="btn icon"
              onClick={() => nav.newSession()}
              aria-label="New session"
              disabled={!repo}
            >
              <Icon name="plus" />
            </button>
            {me}
          </div>
          <div className="pbody">
            <SessionList sessions={sessions.list} perms={perms} spawns={spawns} nav={nav} />
          </div>
        </>
      );
  } else if (tab === 'review') {
    if (route.v === 'file')
      page = <FileDiffPage key={route.path} path={route.path} status={status} nav={nav} />;
    else if (route.v === 'commit') page = <CommitPage status={status} nav={nav} onResult={setResult} />;
    else page = <ChangesPage status={status} nav={nav} result={result} onDismiss={() => setResult(null)} />;
  } else {
    if (route.v === 'view') page = <ViewPage item={route.item} nav={nav} />;
    else if (route.v === 'dev') page = <DevPage nav={nav} />;
    else page = <PreviewHome nav={nav} sessions={sessions.list} />;
  }

  return (
    <>
      {page}
      {showTabs && (
        <div className="ptabs" role="tablist">
          {tabs.map(([id, icon, label, badge]) => (
            <button
              type="button"
              role="tab"
              key={id}
              aria-selected={tab === id}
              className={tab === id ? 'on' : ''}
              onClick={() => {
                if (tab === id) setStacks((s) => ({ ...s, [id]: [{ v: 'home' }] }));
                setTab(id);
              }}
            >
              <Icon name={icon} size="l" />
              {label}
              {badge > 0 && <span className="badge ac">{badge}</span>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
