import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * PTY terminal drawer (D15), desktop only. node-pty lives here and is shared with agents/claude-native.
 *
 * Owner: W3 (see aieditor/docs/WORKSTREAMS.md). Methods: terminal.*.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerTerminal(_router: Router, _ctx: DaemonContext): void {}
