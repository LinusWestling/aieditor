import { APP_NAME } from '@aieditor/shared';
import { usePref } from '../../design/hooks/usePref.ts';
import { useBranches } from '../../domains/git/data.ts';
import { defaultBase } from './BasePicker.tsx';
import type { View } from './ReviewBar.tsx';

const parseView = (v: string): View => (v === 'uni' || v === 'edit' ? v : 'split');
const parseFileView = (v: string): 'tree' | 'list' => (v === 'list' ? 'list' : 'tree');

/**
 * The review tab's remembered choices: diff view, line wrap, tree or flat list (per computer), and the base
 * branch (per repo + branch, cr-base). Without a stored base it is the default branch.
 */
export function useReviewPrefs(repoId: string | undefined, branch: string | null) {
  const [view, setView] = usePref(`${APP_NAME}.reviewView`, 'split' as View, parseView);
  const [wrapPref, setWrap] = usePref(`${APP_NAME}.reviewWrap`, '0'); // stored as '1' / '0'
  const wrap = wrapPref === '1';
  const [fileView, setFileView] = usePref(`${APP_NAME}.fileView`, 'tree' as 'tree' | 'list', parseFileView);
  const [storedBase, setBase] = usePref(`${APP_NAME}.base.${repoId ?? '-'}.${branch ?? 'detached'}`, '');
  const branches = useBranches(!!repoId && !storedBase).data;
  const baseRef = storedBase || (branches ? defaultBase(branches, branch) : null);
  return {
    view,
    setView,
    wrap,
    toggleWrap: () => setWrap(wrap ? '0' : '1'),
    fileView,
    setFileView,
    baseRef,
    setBase,
  };
}
