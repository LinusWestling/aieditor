import type { AgentBackendInfo, BackendId, ProviderId, ProviderUsage, SessionState } from '@aieditor/shared';
import { stateDot } from '../../domains/sessions/logic.ts';

/** Pure phone-only presentation rules. Shared ones live in domains/<domain>/logic.ts. */

/** The domain's stateDot; the phone shows a stopped session as idle (the desktop shows it as done). */
export const phoneStateDot = (s: SessionState, waiting: boolean): string =>
  s === 'stopped' && !waiting ? 'idle' : stateDot(s, waiting);

/** The last two segments of a path ("app/src"), split on both separators (Windows, D19). */
export const shortPath = (p: string): string => p.split(/[\\/]/).filter(Boolean).slice(-2).join('/');

/** The last segment of a path, on either separator. */
export const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** A worktree checkout (the header says "· worktree"), on either separator. */
export const inWorktree = (p: string): boolean => /[\\/]wt[\\/]|\.worktrees/.test(p);

/** The harness name on the new-session picker: Native, ACP, or the backend id without "-acp". */
export const backendName = (b: BackendId): string =>
  b === 'claude-native' ? 'Native' : b === 'claude-acp' ? 'ACP' : b.replace(/-acp$/, '');

/** The status line under a harness choice: install / sign-in state, else its plan. */
export function backendLine(a: AgentBackendInfo | undefined): string {
  if (!a) return 'checking…';
  if (!a.installed) return 'not installed';
  if (a.login.status === 'signed-out' || a.login.status === 'expired') return 'not signed in';
  return a.mock ? 'mock' : (a.login.plan ?? (a.login.method === 'api-key' ? 'API key' : 'signed in'));
}

/** The line under a provider tile: native, its usage, mock, missing, or how it is signed in. */
export function providerLine(
  p: ProviderId,
  agents: AgentBackendInfo[] | undefined,
  usage: ProviderUsage[],
): string {
  const a = agents?.find((x) => x.provider === p && x.installed) ?? agents?.find((x) => x.provider === p);
  const w = usage.find((x) => x.provider === p)?.windows[0];
  if (a?.backend === 'claude-native') return 'native';
  if (w?.usedPct != null) return `${Math.round(w.usedPct)}% used`;
  if (a?.mock) return 'mock';
  if (a && !a.installed) return 'not found on this computer';
  return a?.login.method === 'api-key' ? 'API key' : (a?.login.plan ?? (a ? 'signed in' : ''));
}
