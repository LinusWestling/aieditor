import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const hash = (t: string) => createHash('sha256').update(t).digest();

/**
 * Per-session hub tokens (ARCHITECTURE §4.4). Each session's hub connection carries its own
 * random token, so an agent can only act as itself: the daemon derives the caller's session id
 * from the token, never from anything the agent sends. Only hashes are kept. Tokens live for the
 * daemon's lifetime (one launch) and die with the session.
 */
export class HubTokens {
  #bySession = new Map<string, Buffer>();

  /** Token for a session; a fresh one replaces any earlier token (e.g. after a restart of its CLI). */
  issue(sessionId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.#bySession.set(sessionId, hash(token));
    return token;
  }

  /** The session a token belongs to, or null. Constant-time compare per candidate. */
  resolve(token: string | undefined | null): string | null {
    if (!token || token.length > 256) return null;
    const h = hash(token);
    let found: string | null = null;
    for (const [sessionId, stored] of this.#bySession) {
      if (timingSafeEqual(stored, h)) found = sessionId;
    }
    return found;
  }

  revoke(sessionId: string): void {
    this.#bySession.delete(sessionId);
  }

  has(sessionId: string): boolean {
    return this.#bySession.has(sessionId);
  }
}
