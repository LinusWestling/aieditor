/** Smallest gap between focus re-checks: a sign-in done outside the app shows when you come back. */
const FOCUS_GAP = 10_000;
let lastFocus = 0;
/** Every mounted caller's re-check; the window listeners exist while at least one is subscribed. */
const rechecks = new Set<() => Promise<unknown>>();

const onFocus = () => {
  if (document.visibilityState === 'hidden' || Date.now() - lastFocus < FOCUS_GAP) return;
  const recheck = [...rechecks].pop();
  if (!recheck) return;
  lastFocus = Date.now();
  void recheck().catch(() => {});
};

/**
 * Re-probe the CLIs when the window regains focus (sign-in in a browser or another terminal). Callers share one
 * listener (ref-counted): it stays until the last caller's cleanup runs, and one focus runs one re-check.
 */
export function recheckOnFocus(recheck: () => Promise<unknown>): () => void {
  const entry = () => recheck();
  if (rechecks.size === 0) {
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
  }
  rechecks.add(entry);
  return () => {
    if (!rechecks.delete(entry) || rechecks.size > 0) return;
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onFocus);
  };
}
