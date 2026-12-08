import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Files for the light editor and file browsing. All paths go through core/paths.ts resolveInside().
 *
 * Owner: W1 (see aieditor/docs/WORKSTREAMS.md). Methods: fs.list, fs.read, fs.write (desktop only).
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerFs(_router: Router, _ctx: DaemonContext): void {}
