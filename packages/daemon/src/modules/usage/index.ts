import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Per-provider usage/limits readers (D30, D35). Report only what a CLI reports; unavailable → available:false (n/a).
 *
 * Owner: W7 (see aieditor/docs/WORKSTREAMS.md). Methods: usage.snapshot, usage.refresh.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerUsage(_router: Router, _ctx: DaemonContext): void {}
