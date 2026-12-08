import { createHash, timingSafeEqual } from 'node:crypto';
import type { ClientRole } from '@aieditor/shared';

export interface AuthResult {
  role: ClientRole;
  deviceId?: string;
  deviceToken?: string;
}

/** Device token verification + pairing. Implemented by W5 (modules/remote); scaffold has none. */
export interface DeviceAuthority {
  verify(token: string): Promise<{ deviceId: string } | null>;
  pair(
    code: string,
    deviceName: string,
    kind: 'installed-app' | 'browser',
  ): Promise<{ deviceId: string; token: string } | null>;
}

export const noDevices: DeviceAuthority = {
  verify: async () => null,
  pair: async () => null,
};

/** Constant-time compare of two secrets (hash first so lengths match). */
export function secretEquals(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Host header allow-list (DNS-rebinding defence) and Origin check (cross-site WebSocket
 * hijacking defence). A page on any other origin must never reach the daemon, even on loopback.
 */
export class OriginPolicy {
  #hosts = new Set<string>();
  #origins = new Set<string>();

  allowLoopback(port: number): void {
    for (const h of ['127.0.0.1', 'localhost', '[::1]']) {
      this.#hosts.add(`${h}:${port}`);
      this.#origins.add(`http://${h}:${port}`);
    }
  }

  allowOrigin(origin: string): void {
    const u = new URL(origin);
    this.#origins.add(u.origin);
    this.#hosts.add(u.host);
  }

  hostOk(host: string | undefined): boolean {
    return !!host && this.#hosts.has(host.toLowerCase());
  }

  /** Browsers always send Origin on WebSocket upgrades; a missing Origin is a non-browser client. */
  originOk(origin: string | undefined): boolean {
    if (origin === undefined) return true;
    return this.#origins.has(origin.toLowerCase());
  }
}
