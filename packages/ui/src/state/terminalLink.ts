/**
 * "Run this command in a terminal" requests from anywhere (a CLI's own login from a sign-in card).
 * The terminal drawer (W3) listens for `app:terminal-run` and sets `accepted` when it takes it; without a
 * drawer the caller falls back to showing the command.
 */
export function runInTerminal(command: string[], cwd: string, title: string): boolean {
  const detail = { command, cwd, title, accepted: false };
  window.dispatchEvent(new CustomEvent('app:terminal-run', { detail }));
  return detail.accepted;
}
