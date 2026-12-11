import { useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';

/**
 * Branches of one repository (`git.branches`); no id or `active: false` loads nothing. A repo switch never
 * shows the previous repo's list (useRpc drops answers for old params).
 */
export function useRepoBranches(repoId: string | undefined, active = true) {
  return useRpc('git.branches', active && repoId ? { repoId } : null);
}

/** Branches of the open repository. */
export function useBranches(active = true) {
  const { repo } = useApp();
  return useRepoBranches(repo?.id, active);
}
