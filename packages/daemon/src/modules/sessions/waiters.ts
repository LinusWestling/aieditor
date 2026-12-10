import type { SessionState, SessionSummary } from '@aieditor/shared';
import { RpcFailure } from '../../core/errors.ts';

/**
 * `waitFor` callers (hub turns, tests): each is checked again on every session change (`notify`)
 * and settles once, on a wanted state, the session's removal, its timeout or its abort signal.
 */
export class StateWaiters {
  #get: (sessionId: string) => SessionSummary | undefined;
  #waiters = new Set<() => void>();

  constructor(get: (sessionId: string) => SessionSummary | undefined) {
    this.#get = get;
  }

  /** A session changed or was removed. */
  notify(): void {
    for (const w of [...this.#waiters]) w();
  }

  waitFor(
    sessionId: string,
    states: SessionState[],
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<SessionSummary> {
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const onAbort = () => done(() => reject(new RpcFailure('conflict', 'aborted')));
      const done = (f: () => void) => {
        this.#waiters.delete(check);
        if (timer) clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        f();
      };
      const check = () => {
        const s = this.#get(sessionId);
        if (!s) return done(() => reject(new RpcFailure('not_found', 'session closed')));
        if (states.includes(s.state)) done(() => resolve(s));
      };
      if (opts.timeoutMs)
        timer = setTimeout(() => done(() => reject(new RpcFailure('conflict', 'timeout'))), opts.timeoutMs);
      if (opts.signal?.aborted) {
        onAbort();
        return;
      }
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      this.#waiters.add(check);
      check();
    });
  }
}
