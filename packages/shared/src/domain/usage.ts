import type { BackendId, LoginMethod, LoginStatus, ProviderId } from './agents.ts';

/** Usage/limits strip (D30, D35). Only what a CLI reports; nothing is estimated. */
export interface UsageWindow {
  id: 'session' | 'weekly' | string;
  label: string;
  /** null = the CLI did not report it → UI shows "n/a". */
  usedPct: number | null;
  resetsAt?: string;
}

export type UsageSource =
  | 'claude-statusline'
  | 'claude-hooks'
  | 'acp-quota'
  | 'acp-usage'
  | 'cli-command'
  | 'none';

export interface ProviderUsage {
  provider: ProviderId;
  backend: BackendId;
  source: UsageSource;
  /** false → render "n/a" (ag-usage-na). */
  available: boolean;
  login: { status: LoginStatus; method: LoginMethod | null; plan?: string };
  windows: UsageWindow[];
  context?: { usedTokens: number; limitTokens?: number };
  cache?: 'warm' | 'cold';
  /** API-key sessions only (ag-usage-api). */
  spend?: { today?: number; month?: number; budget?: number; currency: string };
  /** Set while a limit is hit (ag-limit). */
  limitHit?: { windowId: string; resetsAt?: string };
  updatedAt: string;
}
