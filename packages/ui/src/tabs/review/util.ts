import { APP_NAME, type GitFileState } from '@aieditor/shared';

export const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);
export const dirName = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');

/** "2 min", "1 h", "yesterday", "3 days": the history list's compact age. */
export function relTime(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  if (s < 172_800) return 'yesterday';
  if (s < 30 * 86_400) return `${Math.floor(s / 86_400)} days`;
  return new Date(iso).toLocaleDateString();
}

const LETTER: Partial<Record<GitFileState, string>> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};
export const stateLetter = (s: GitFileState): string => LETTER[s] ?? '?';
/** Letter classes in the design CSS: M (warn), A (add), D (del). Others fall back to muted. */
export const stateClass = (s: GitFileState): string => {
  const l = stateLetter(s);
  return l === 'U' || l === 'R' || l === 'C' ? 'A' : l;
};

/** Commands other parts of the app send to the review tab (palette, branch pill, toasts). */
export type ReviewCmd =
  | 'log'
  | 'stash'
  | 'merge'
  | 'branch'
  | 'base'
  | 'changes'
  | 'discard-all'
  | 'new-branch';
export const REVIEW_CMD = `${APP_NAME}:review-cmd`;
export const sendReviewCmd = (cmd: ReviewCmd): void => {
  window.dispatchEvent(new CustomEvent(REVIEW_CMD, { detail: cmd }));
};

/** "origin/main" → "origin". */
export const remoteOf = (upstream: string | null | undefined): string => upstream?.split('/')[0] ?? 'origin';
