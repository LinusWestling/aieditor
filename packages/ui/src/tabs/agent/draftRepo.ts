import type { RecentRepo, SessionSummary } from '@aieditor/shared';

/** The repositories a new session can start in: repositories by recency (the daemon's order), folders after. */
export function draftRepoItems(repos: readonly RecentRepo[]): RecentRepo[] {
  return [...repos.filter((r) => r.kind !== 'folder'), ...repos.filter((r) => r.kind === 'folder')];
}

/**
 * The repository a new session starts in: the user's pick while it is still known (the + on a repository
 * heading picks that one). Otherwise, viewing one repository: that one (else the most recent). Viewing all
 * repositories, the general + starts empty so the user chooses, unless there is only one to choose.
 */
export function draftRepoId(
  picked: string | null,
  windowRepo: string | undefined,
  repos: readonly RecentRepo[],
  scope: 'repo' | 'all' = 'repo',
): string | undefined {
  if (picked && repos.some((r) => r.id === picked)) return picked;
  const items = draftRepoItems(repos);
  if (scope === 'all') return items.length === 1 ? items[0]?.id : undefined;
  return windowRepo ?? items[0]?.id;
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
