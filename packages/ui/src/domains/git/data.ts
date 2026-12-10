import { useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';

/**
 * Branches of the open repository (`git.branches`); `active: false` loads nothing. A repo switch never
 * shows the previous repo's list (useRpc drops answers for old params).
 */
export function useBranches(active = true) {
  const { repo } = useApp();
  return useRpc('git.branches', active && repo ? { repoId: repo.id } : null);
}
