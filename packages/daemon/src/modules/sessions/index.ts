import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Session registry shared by all agent backends: lifecycle, chat items, approvals queue, mode switching (yolo needs confirmYolo). Backends implement agents/backend.ts.
 *
 * Owner: W2 (see aieditor/docs/WORKSTREAMS.md). Methods: agents.list, session.*, permission.*.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerSessions(_router: Router, _ctx: DaemonContext): void {}
