import { APP_NAME, type RepoInfo, type ThemePref } from '@aieditor/shared';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ApiClient, type ConnState, readToken } from '../api/client.ts';
import { getThemePref, setThemePref } from './theme.ts';

export type TabId = 'agent' | 'review' | 'preview';

interface AppState {
  api: ApiClient;
  conn: ConnState;
  repo: RepoInfo | null;
  /** True until the last repository has been looked up, so screens do not flash "No repository open". */
  restoring: boolean;
  setRepo: (r: RepoInfo | null) => void;
  tab: TabId;
  setTab: (t: TabId) => void;
  theme: ThemePref;
  setTheme: (t: ThemePref) => void;
  toast: (text: string, level?: 'info' | 'error') => void;
  toastMsg: { text: string; level: 'info' | 'error' } | null;
}

const Ctx = createContext<AppState | null>(null);
const LAST_REPO = `${APP_NAME}.lastRepo`;
const LAST_TAB = `${APP_NAME}.tab`;

export function AppProvider({ children }: { children: ReactNode }) {
  const api = useMemo(() => new ApiClient(readToken()), []);
  const [conn, setConn] = useState<ConnState>(api.state);
  const [repo, setRepoState] = useState<RepoInfo | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [tab, setTabState] = useState<TabId>(() => (localStorage.getItem(LAST_TAB) as TabId) || 'agent');
  const [theme, setThemeState] = useState<ThemePref>(getThemePref);
  const [toastMsg, setToast] = useState<AppState['toastMsg']>(null);

  useEffect(() => {
    const off = api.onState(() => setConn(api.state));
    api.connect();
    return () => {
      off();
      api.close();
    };
  }, [api]);

  // Restore the last repo once connected.
  useEffect(() => {
    if (conn === 'unauthorized') setRestoring(false);
    if (conn !== 'open' || repo) return;
    const last = localStorage.getItem(LAST_REPO);
    api
      .call('repo.recent', {})
      .then((recent) => {
        const pick = recent.find((r) => r.id === last) ?? recent[0];
        return pick ? api.call('repo.get', { repoId: pick.id }) : null;
      })
      .then((r) => r && setRepoState(r))
      .catch(() => {})
      .finally(() => setRestoring(false));
  }, [api, conn, repo]);

  const setRepo = useCallback((r: RepoInfo | null) => {
    setRepoState(r);
    if (r) localStorage.setItem(LAST_REPO, r.id);
  }, []);
  const setTab = useCallback((t: TabId) => {
    setTabState(t);
    localStorage.setItem(LAST_TAB, t);
  }, []);
  const setTheme = useCallback((t: ThemePref) => {
    setThemePref(t);
    setThemeState(t);
  }, []);
  const toast = useCallback((text: string, level: 'info' | 'error' = 'info') => {
    setToast({ text, level });
    // Long messages (a git error with advice) need longer than one glance; errors stay a bit longer than news.
    const ms = Math.min(15000, Math.max(level === 'error' ? 7000 : 4500, text.length * 60));
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), ms);
  }, []);

  const value: AppState = {
    api,
    conn,
    repo,
    restoring: restoring && !repo,
    setRepo,
    tab,
    setTab,
    theme,
    setTheme,
    toast,
    toastMsg,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
