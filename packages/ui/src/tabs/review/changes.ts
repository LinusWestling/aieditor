import type { GitStatusEntry } from '@aieditor/shared';
import { stateClass, stateLetter } from './util.ts';

const NOT_CHANGED = new Set(['unmodified', 'untracked', 'conflicted', 'ignored']);

export function changedFiles(entries: GitStatusEntry[], filter: string) {
  return entries
    .flatMap((entry) => {
      if (filter && !entry.path.toLowerCase().includes(filter)) return [];
      const staged = !NOT_CHANGED.has(entry.index);
      const unstaged =
        entry.index === 'untracked' || (!NOT_CHANGED.has(entry.worktree) && entry.index !== 'conflicted');
      if (!staged && !unstaged) return [];
      const state = unstaged ? (entry.index === 'untracked' ? entry.index : entry.worktree) : entry.index;
      return [
        {
          path: entry.path,
          entry,
          staged,
          unstaged,
          side: unstaged ? ('unstaged' as const) : ('staged' as const),
          letter: stateLetter(state),
          cls: stateClass(state),
        },
      ];
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export type ChangedFile = ReturnType<typeof changedFiles>[number];

export const stagedPaths = (e: GitStatusEntry) => (e.origPath ? [e.path, e.origPath] : [e.path]);
