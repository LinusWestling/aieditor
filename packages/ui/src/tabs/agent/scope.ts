import { APP_NAME, type RecentRepo, type SessionSummary } from '@aieditor/shared';
import { isLive } from '../../domains/sessions/archive.ts';
import { buildTree, subCounts } from '../../domains/sessions/list.ts';
import type { GroupFolds } from '../../domains/sessions/logic.ts';
import { repoLabel } from '../../state/repoLabel.ts';

/**
 * The sidebar: sessions grouped under one quiet heading per repository, with an "active/total" counter. The order is fixed (by name), never by which repository the window is in or what is running, so the list
 * does not move under the cursor; repositories with nothing running fold by default.
 */
export interface RepoGroup {
  repoId: string;
  name: string;
  folder: boolean;
  /** Non-archived sessions of this repository (children included, for the tree). */
  sessions: SessionSummary[];
  /** Top-level sessions that are working (or whose children are) and not blocked on the user. */
  running: number;
  /** Top-level sessions that need the user (a pending permission, here or below). */
  needs: number;
  /** All top-level sessions. */
  total: number;
  /** Non-archived sessions and sub-agents that are working or waiting on the user (the counter's first number). */
  active: number;
  /** Latest activity, for ordering. */
  updatedAt: string;
}

/** The heading's count text, shown only while the group is folded: "1 running · 1 needs you", or "3 sessions". */
export function countsText(g: Pick<RepoGroup, 'running' | 'needs' | 'total'>): string {
  const parts = [
    ...(g.running > 0 ? [`${g.running} running`] : []),
    ...(g.needs > 0 ? [`${g.needs} needs you`] : []),
  ];
  if (parts.length > 0) return parts.join(' · ');
  return `${g.total} session${g.total === 1 ? '' : 's'}`;
}

/** The heading's counter: active sessions and sub-agents over every non-archived one, "1/4". */
export const counterText = (g: Pick<RepoGroup, 'active' | 'sessions'>) => `${g.active}/${g.sessions.length}`;

/**
 * Group sessions by repository. `perms` is the set of session ids with a pending permission. A repository that is
 * not in `repos` is still grouped (named "Unknown repository").
 */
export function groupByRepo(
  sessions: SessionSummary[],
  repos: RecentRepo[],
  perms: ReadonlySet<string> = new Set(),
): RepoGroup[] {
  const byRepo = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    if (s.archived) continue;
    byRepo.set(s.repoId, [...(byRepo.get(s.repoId) ?? []), s]);
  }
  const info = new Map(repos.map((r) => [r.id, r]));
  const groups: RepoGroup[] = [];
  for (const [repoId, list] of byRepo) {
    const tree = buildTree(list);
    let running = 0;
    let needs = 0;
    for (const root of tree.roots) {
      const c = subCounts(tree, root.id, perms);
      const blocked = root.state === 'waiting' || perms.has(root.id) || c.needs;
      if (blocked) needs += 1;
      else if (isLive(root) || c.active > 0) running += 1;
    }
    const r = info.get(repoId);
    groups.push({
      repoId,
      name: r ? repoLabel(r, repos) : 'Unknown repository',
      folder: r?.kind === 'folder',
      sessions: list,
      running,
      needs,
      total: tree.roots.length,
      active: list.filter(isLive).length,
      updatedAt:
        list
          .map((s) => s.updatedAt)
          .sort()
          .at(-1) ?? '',
    });
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name) || a.repoId.localeCompare(b.repoId));
}

/** Is something going on in this group (so it opens by default)? */
export const isActiveGroup = (g: Pick<RepoGroup, 'running' | 'needs'>) => g.running > 0 || g.needs > 0;

/**
 * Is the group folded? A recorded fold (`folds`: a click, or the reveal for a session selected from
 * elsewhere) wins; otherwise a group folds when nothing in it is active, except the repository the window is
 * in. The selected session never forces a group open: useSidebarState reveals its group once, and a click on
 * the heading collapses it again.
 */
export function isFolded(
  g: RepoGroup,
  folds: GroupFolds,
  opts: { current?: string | undefined } = {},
): boolean {
  const f = folds[g.repoId];
  if (f) return !f.open;
  return !isActiveGroup(g) && g.repoId !== opts.current;
}

/* Which repository groups the user folded or opened by hand, kept per repository across restarts. */
const FOLD_KEY = `${APP_NAME}.sessions.repoFold`;
export function readRepoFolds(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? '{}') as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'boolean')) as Record<
      string,
      boolean
    >;
  } catch {
    return {};
  }
}
export function writeRepoFolds(folds: Readonly<Record<string, boolean>>): void {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(folds));
  } catch {}
}
