import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Short-lived HMAC tokens. The key lives only in memory, so every daemon launch invalidates
 * all earlier URLs and cookies. Payloads are JSON with an `exp` (ms epoch) and a kind `k`
 * so a token minted for one purpose can never be replayed for another.
 */
export class Signer {
  #key = randomBytes(32);

  sign(payload: Record<string, string | number>, ttlMs: number): { token: string; expiresAt: number } {
    const expiresAt = Date.now() + ttlMs;
    const body = Buffer.from(JSON.stringify({ ...payload, exp: expiresAt })).toString('base64url');
    return { token: `${body}.${this.#mac(body)}`, expiresAt };
  }

  /** Returns the payload when the signature and expiry hold and `kind` matches; otherwise null. */
  verify(token: string | null | undefined, kind: string): Record<string, string | number> | null {
    if (!token) return null;
    const [body, sig, extra] = token.split('.');
    if (!body || !sig || extra !== undefined) return null;
    const want = Buffer.from(this.#mac(body));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    try {
      const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<
        string,
        string | number
      >;
      if (p.k !== kind || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
      return p;
    } catch {
      return null;
    }
  }

  #mac(body: string): string {
    return createHmac('sha256', this.#key).update(body).digest('base64url');
  }
}

/** Constant-time compare of two secrets (hash first so lengths match). */
export function secretEquals(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
