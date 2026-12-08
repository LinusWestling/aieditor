import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Shared skills (D26): ~/.agents/skills and <repo>/.agents/skills, per-skill links into .claude/skills, allowed-tools flagging.
 *
 * Owner: W7 (see aieditor/docs/WORKSTREAMS.md). Methods: skills.list.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerSkills(_router: Router, _ctx: DaemonContext): void {}
