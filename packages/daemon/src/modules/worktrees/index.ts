import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Git worktrees for parallel and hub-spawned sessions (D5). Default location: sibling folder `../<repo>.wt/<branch>` (NOTES q12).
 *
 * Owner: W4 (see aieditor/docs/WORKSTREAMS.md). Methods: worktree.list, worktree.create, worktree.remove.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerWorktrees(_router: Router, _ctx: DaemonContext): void {}
