import type { ProviderId } from '@aieditor/shared';

/**
 * Usage/limits strip above every composer (D30). W7 owns this folder (strip states, ag-usage panel,
 * ag-near-limit, ag-limit + handoff, ag-usage-na, ag-usage-api). W2's composer mounts it.
 */
export function UsageStrip(_props: { sessionId?: string; provider?: ProviderId }) {
  return null;
}
