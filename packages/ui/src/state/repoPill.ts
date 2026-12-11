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
 * The top bar's repository pill. On the Agent tab it is locked to "All repos" (each session names its
 * repository, a new one picks it in the composer); on Code review and Preview it is the repository switcher.
 */
export function repoPill(
  tab: TabId,
  repo: { label: string; path: string } | null,
  restoring: boolean,
): RepoPill {
  if (tab === 'agent') {
    return {
      text: ALL_REPOS,
      locked: true,
      title: 'Sessions from every repository. Pick a new session’s repository in its composer.',
    };
  }
  return {
    text: repo?.label ?? (restoring ? ' ' : 'Open a repository'),
    locked: false,
    title: repo?.path,
  };
}
