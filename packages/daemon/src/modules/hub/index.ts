import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Hub MCP server given to every session (D23–D25): list/read sessions in the same repo, spawn (approval enforced HERE, D24/D33), send_message, wait, report_to_parent. Agent-to-agent text is untrusted.
 *
 * Owner: W4 (see aieditor/docs/WORKSTREAMS.md). Methods: hub.spawn.list, hub.spawn.respond, hub.autoDelegate.set, hub.handoff.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerHub(_router: Router, _ctx: DaemonContext): void {}
