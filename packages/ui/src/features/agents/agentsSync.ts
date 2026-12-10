/** Smallest gap between focus re-checks: a sign-in done outside the app shows when you come back. */
const FOCUS_GAP = 10_000;
let lastFocus = 0;
let focusHooked = false;

/** Re-probe the CLIs when the window regains focus (sign-in in a browser or another terminal). */
export function recheckOnFocus(recheck: () => Promise<unknown>): () => void {
  if (focusHooked) return () => {};
  focusHooked = true;
  const h = () => {
    if (document.visibilityState === 'hidden' || Date.now() - lastFocus < FOCUS_GAP) return;
    lastFocus = Date.now();
    void recheck().catch(() => {});
  };
  window.addEventListener('focus', h);
  document.addEventListener('visibilitychange', h);
  return () => {
    focusHooked = false;
    window.removeEventListener('focus', h);
    document.removeEventListener('visibilitychange', h);
  };
}
