import type { AgentBackendInfo } from '@aieditor/shared';

/**
 * One fresh `agents.list` shared by every hook that shows agents: a re-check anywhere (Settings, profile
 * menu, sign-in polling, window focus) updates the picker and every other list at once.
 */
const EVENT = 'app:agents';

export function publishAgents(list: AgentBackendInfo[]): void {
  window.dispatchEvent(new CustomEvent<AgentBackendInfo[]>(EVENT, { detail: list }));
}

export function onAgents(fn: (list: AgentBackendInfo[]) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<AgentBackendInfo[]>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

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
