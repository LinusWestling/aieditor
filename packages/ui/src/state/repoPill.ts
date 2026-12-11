import type { Scope, TabId } from './app.tsx';

/** Every app start (and sign-in) opens on every repository's sessions, not on one repository. */
export const START_SCOPE: Scope = 'all';

export const ALL_REPOS = 'All repos';

export interface RepoPill {
  text: string;
  /** Shown but not a switcher: the Agent tab spans every repository, a new session picks its own. */
  locked: boolean;
  title: string | undefined;
}

/**
 * The top bar's repository pill. On the Agent tab it is locked (a session's repository is chosen by opening that
 * session, a new one picks it in the composer) and names the repository or folder the open session works in, so
 * it is always visible; "All repos" only while there is none. On Code review and Preview it is the switcher.
 */
export function repoPill(
  tab: TabId,
  repo: { label: string; path: string } | null,
  restoring: boolean,
): RepoPill {
  if (tab === 'agent') {
    return {
      text: repo?.label ?? ALL_REPOS,
      locked: true,
      title: repo
        ? `${repo.path} · open a session of another repository to switch`
        : 'Sessions from every repository. Pick a new session’s repository in its composer.',
    };
  }
  return {
    text: repo?.label ?? (restoring ? ' ' : 'Open a repository'),
    locked: false,
    title: repo?.path,
  };
}
