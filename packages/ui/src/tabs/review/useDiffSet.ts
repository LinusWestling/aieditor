import type { GitDiffFile } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { useApp } from '../../state/app.tsx';

/** Window narrower than the wireframes' wide layout (sh-narrow-review): collapse the tree, force unified. */
export function useNarrow(maxWidth = 1080): boolean {
  const q = `(max-width: ${maxWidth}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const fn = () => setNarrow(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, [q]);
  return narrow;
}

export interface DiffQueryParams {
  staged?: boolean;
  base?: string;
  commit?: string;
  path?: string;
}

/** Load `git.diff` for a query and reload whenever `sig` changes (status or file-change signature). */
export function useDiffSet(query: DiffQueryParams | null, sig: string) {
  const { api, conn, repo } = useApp();
  const [state, setState] = useState<{ files?: GitDiffFile[]; error?: Error; loading: boolean }>({
    loading: !!query,
  });
  const key = query === null || !repo ? null : JSON.stringify(query);
  const repoId = repo?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for query; sig forces a reload.
  useEffect(() => {
    if (key === null || conn !== 'open' || !repoId) {
      setState({ loading: false });
      return;
    }
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    api.call('git.diff', { repoId, ...JSON.parse(key) }).then(
      (files) => live && setState({ files, loading: false }),
      (error: Error) => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
  }, [api, conn, repoId, key, sig]);
  return state;
}
