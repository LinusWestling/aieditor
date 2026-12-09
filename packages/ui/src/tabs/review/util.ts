import { APP_NAME, type GitFileState } from '@aieditor/shared';

/** Last path segment; a directory entry (`app/`) keeps its trailing slash so it never reads as empty. */
export const baseName = (p: string): string => {
  const dir = p.endsWith('/');
  const t = dir ? p.slice(0, -1) : p;
  return t.slice(t.lastIndexOf('/') + 1) + (dir ? '/' : '');
};
export const dirName = (p: string): string => {
  const t = p.endsWith('/') ? p.slice(0, -1) : p;
  return t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : '.';
};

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
  | 'new-branch'
  | 'keys';
export const REVIEW_CMD = `${APP_NAME}:review-cmd`;
export const sendReviewCmd = (cmd: ReviewCmd): void => {
  window.dispatchEvent(new CustomEvent(REVIEW_CMD, { detail: cmd }));
};

/**
 * Open files in Code review on a given side (the Agent tab's files chip and "Open in review": the agent's
 * own working-tree change, not a staged change of the same file). Code review may not be mounted yet, so
 * the request is kept until it reads it on mount; a mounted tab gets the event.
 */
export interface ReviewOpen {
  paths: string[];
  side: 'unstaged' | 'staged';
}
export const REVIEW_OPEN = `${APP_NAME}:review-open`;
let pendingOpen: ReviewOpen | null = null;
export const openInReview = (req: ReviewOpen): void => {
  pendingOpen = req;
  window.dispatchEvent(new CustomEvent(REVIEW_OPEN, { detail: req }));
};
export const takeReviewOpen = (): ReviewOpen | null => {
  const req = pendingOpen;
  pendingOpen = null;
  return req;
};

/** "origin/main" → "origin". */
export const remoteOf = (upstream: string | null | undefined): string => upstream?.split('/')[0] ?? 'origin';

/** Select a session by id (detail = session id); AgentTab listens. */
export const SELECT_SESSION = `${APP_NAME}:select-session`;
