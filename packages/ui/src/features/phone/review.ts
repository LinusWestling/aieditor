import type { GitOpResult, GitStatus, GitStatusEntry } from '@aieditor/shared';

/** Pure helpers of the phone's review pages: status letters, git output lines, the branch line. */

export const LETTER: Record<string, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};
export const entryState = (e: GitStatusEntry) => (e.worktree !== 'unmodified' ? e.worktree : e.index);
/** The one line of git output worth showing: the ref update, or the rejection. */
export function keyLine(r: GitOpResult): string {
  const lines = `${r.stderr}\n${r.stdout}`
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    lines.find((l) => l.startsWith('!') || l.startsWith('error:')) ??
    lines.find((l) => /\.\.|->/.test(l)) ??
    lines.slice(-2).join('\n')
  );
}
export const newSha = (r: GitOpResult): string | null =>
  /\.\.([0-9a-f]{7,})/.exec(`${r.stderr}${r.stdout}`)?.[1] ?? null;
export const staged = (e: GitStatusEntry) =>
  e.index !== 'unmodified' && e.index !== 'untracked' && e.index !== 'ignored';

export function branchLine(st?: GitStatus): string {
  if (!st) return '';
  const b = st.branch;
  const name = b.branch ?? `detached ${b.oid?.slice(0, 7) ?? ''}`;
  const sync = b.upstream
    ? b.ahead || b.behind
      ? `${b.ahead ? ` ↑${b.ahead}` : ''}${b.behind ? ` ↓${b.behind}` : ''}`
      : ' · in sync'
    : '';
  return `${name}${sync}`;
}

/** The folder of a repo-relative path ("root" for a top-level file). */
export const dirOf = (path: string): string =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'root';
