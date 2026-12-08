import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Preview tab files (D11): agent outputs, signed short-lived file URLs served under /api/files/.
 *
 * Owner: W6 (see aieditor/docs/WORKSTREAMS.md). Methods: preview.list, preview.url.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerPreview(_router: Router, _ctx: DaemonContext): void {}
