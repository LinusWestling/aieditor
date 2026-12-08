import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Per-repo run configs in .<APP_NAME>/run.json (D16), process lifecycle, logs, and the preview proxy on its OWN origin/port (origin isolation).
 *
 * Owner: W6 (see aieditor/docs/WORKSTREAMS.md). Methods: devserver.*.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerDevServer(_router: Router, _ctx: DaemonContext): void {}
