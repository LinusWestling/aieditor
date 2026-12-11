import type { RecentRepo, SessionSummary } from '@aieditor/shared';

/** The repositories a new session can start in: repositories by recency (the daemon's order), folders after. */
export function draftRepoItems(repos: readonly RecentRepo[]): RecentRepo[] {
  return [...repos.filter((r) => r.kind !== 'folder'), ...repos.filter((r) => r.kind === 'folder')];
}

/**
 * The repository a new session starts in: the user's pick while it is still known, else the repository the
 * window is in, else the most recent one.
 */
export function draftRepoId(
  picked: string | null,
  windowRepo: string | undefined,
  repos: readonly RecentRepo[],
): string | undefined {
  if (picked && repos.some((r) => r.id === picked)) return picked;
  return windowRepo ?? draftRepoItems(repos)[0]?.id;
}

/** Repositories where a top-level session is working: a new session there starts in its own worktree. */
export function busyRepoIds(sessions: readonly SessionSummary[]): Set<string> {
  return new Set(
    sessions
      .filter(
        (s) => s.origin !== 'subagent' && !s.archived && ['running', 'waiting', 'starting'].includes(s.state),
      )
      .map((s) => s.repoId),
  );
}
