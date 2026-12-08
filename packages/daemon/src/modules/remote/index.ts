import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';

/**
 * Remote access providers (tailscale serve in the foreground / cloudflared), QR pairing, device tokens, VAPID web push (D2, D7, D17, D27).
 *
 * Owner: W5 (see aieditor/docs/WORKSTREAMS.md). Methods: remote.*, pairing.start, devices.*, push.*.
 * Until implemented, these methods answer `not_implemented`.
 */
export function registerRemote(_router: Router, _ctx: DaemonContext): void {}
