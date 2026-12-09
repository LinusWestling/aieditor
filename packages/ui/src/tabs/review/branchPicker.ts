import type { BranchHead, GitBranch } from '@aieditor/shared';

/** "1 uncommitted change comes along" / "Your 3 uncommitted changes come along" (null when there are none). */
export function dirtyNote(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? 'Your 1 uncommitted change comes along' : `Your ${n} uncommitted changes come along`;
}

/** Same rules git enforces on ref names, as far as the picker needs them before it asks git. */
export function validBranchName(name: string): boolean {
  return name.length > 0 && !/[\s~^:?*[\\]/.test(name) && !name.startsWith('-') && !name.includes('..');
}

export interface PickerRows {
  /** Current branch first, then locals by most recent commit. */
  local: GitBranch[];
  /** Remote branches that have no local twin. */
  remote: GitBranch[];
  /** True when the query names an existing local branch or a valid new name. */
  canCreate: boolean;
}

/**
 * The branches to list. `branches` is git.branches as returned; `head` supplies the current branch of a
 * repo with no commits yet (git lists no ref for an unborn branch, so it is synthesised and marked current).
 */
export function pickerRows(branches: GitBranch[], head: BranchHead | undefined, query: string): PickerRows {
  const needle = query.trim().toLowerCase();
  const all = [...branches];
  if (head?.branch && !all.some((b) => !b.remote && b.name === head.branch)) {
    all.push({ name: head.branch, remote: false, current: true });
  }
  const hit = (b: GitBranch) => b.name.toLowerCase().includes(needle);
  const when = (b: GitBranch) => (b.lastCommit ? Date.parse(b.lastCommit.date) || 0 : 0);
  const locals = all.filter((b) => !b.remote);
  const local = locals
    .filter(hit)
    .sort(
      (a, b) => Number(b.current) - Number(a.current) || when(b) - when(a) || a.name.localeCompare(b.name),
    );
  const names = new Set(locals.map((b) => b.name));
  const remote = all
    .filter((b) => b.remote && hit(b) && !names.has(b.name.slice(b.name.indexOf('/') + 1)))
    .sort((a, b) => when(b) - when(a) || a.name.localeCompare(b.name));
  const q = query.trim();
  const canCreate = validBranchName(q) && !all.some((b) => b.name === q);
  return { local, remote, canCreate };
}

/** "↑2 ↓1", or '' when level. */
export function aheadBehind(b: { ahead?: number; behind?: number }): string {
  return [b.ahead ? `↑${b.ahead}` : '', b.behind ? `↓${b.behind}` : ''].filter(Boolean).join(' ');
}

export type PickItem = { kind: 'local' | 'wt' | 'remote'; b: GitBranch } | { kind: 'create' };
