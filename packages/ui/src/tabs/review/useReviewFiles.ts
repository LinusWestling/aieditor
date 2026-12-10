import type { GitDiffFile, GitStatus } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { treeOrder } from '../../domains/git/tree.ts';
import { useApp } from '../../state/app.tsx';
import { changedFiles } from './changes.ts';
import type { ReviewItem, Selection, Sidebar } from './selection.ts';
import { useDiffSet } from './useDiffSet.ts';
import { stateClass, stateLetter } from './util.ts';

/**
 * What the review tab lists and diffs: unstaged, staged and base diffs (reloaded when the status or a file on
 * disk changes), the changed files under the filter, and `items`, the order J/K walk: exactly the order the
 * list shows (tree order, or flat A→Z).
 */
export function useReviewFiles(
  status: GitStatus | undefined,
  o: { sidebar: Sidebar; baseRef: string | null; fileView: 'tree' | 'list'; filter: string },
) {
  const { repo } = useApp();
  const [fsTick, setFsTick] = useState(0);
  const bumpFs = () => setFsTick((t) => t + 1);
  useEvent('fs.changed', (e) => e.repoId === repo?.id && bumpFs());

  const sig = status
    ? `${status.branch.oid}|${status.entries.map((e) => `${e.path}:${e.index}${e.worktree}`).join(',')}|${fsTick}`
    : '';
  const hasChanges = !!status && !status.clean;
  const unstaged = useDiffSet(hasChanges ? {} : null, sig);
  const staged = useDiffSet(hasChanges ? { staged: true } : null, sig);
  const base = useDiffSet(o.sidebar === 'base' && o.baseRef ? { base: o.baseRef } : null, sig);

  const fq = o.sidebar === 'changes' ? o.filter.trim().toLowerCase() : '';
  const changes = useMemo(() => changedFiles(status?.entries ?? [], fq), [status?.entries, fq]);
  const changeByPath = useMemo(() => new Map(changes.map((item) => [item.path, item])), [changes]);
  const { sidebar, fileView } = o;
  const items = useMemo((): readonly ReviewItem[] => {
    if (sidebar !== 'base') return fileView === 'tree' ? treeOrder(changes) : changes;
    const files = [...(base.files ?? [])];
    const ordered =
      fileView === 'tree' ? treeOrder(files) : files.sort((a, b) => a.path.localeCompare(b.path));
    return ordered.map((f) => ({
      path: f.path,
      side: 'base' as const,
      letter: stateLetter(f.status),
      cls: stateClass(f.status),
    }));
  }, [sidebar, base.files, changes, fileView]);

  /** The diff of the selected file on its side. */
  const fileOf = (sel: Selection | null): GitDiffFile | undefined =>
    sel
      ? (sel.side === 'base' ? base.files : sel.side === 'staged' ? staged.files : unstaged.files)?.find(
          (f) => f.path === sel.path,
        )
      : undefined;

  return {
    unstaged,
    staged,
    base,
    fq,
    changes,
    changeByPath,
    items,
    fileOf,
    loading: unstaged.loading || staged.loading || base.loading,
    bumpFs,
  };
}
