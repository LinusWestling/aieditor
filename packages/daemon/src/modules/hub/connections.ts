/**
 * Which sessions' hub connections are up: an agent can call hub tools (report_to_parent …) only after its
 * MCP client listed them. Claude Code connects its MCP servers after it starts, so a task handed over at
 * once can arrive while the hub tools are still missing; the hub waits for this before giving it the task.
 */
/** How a wait for a session's hub connection ended. */
export type HubReady = 'up' | 'timeout' | 'gone';

export class HubConnections {
  readonly #up = new Set<string>();
  readonly #waiters = new Map<string, Set<(r: HubReady) => void>>();

  /** The session's MCP client listed the hub tools. */
  mark(sessionId: string): void {
    this.#up.add(sessionId);
    this.#settle(sessionId, 'up');
  }

  /** 'up' once the session is connected, 'timeout' after `timeoutMs`, 'gone' if it is forgotten first. */
  ready(sessionId: string, timeoutMs: number): Promise<HubReady> {
    if (this.#up.has(sessionId)) return Promise.resolve('up');
    return new Promise((resolve) => {
      const list = this.#waiters.get(sessionId) ?? new Set();
      const done = (r: HubReady) => {
        clearTimeout(timer);
        list.delete(done);
        resolve(r);
      };
      const timer = setTimeout(() => done('timeout'), timeoutMs);
      timer.unref?.();
      list.add(done);
      this.#waiters.set(sessionId, list);
    });
  }

  /** The session is gone: its waits end with 'gone' (no timer outlives it). */
  forget(sessionId: string): void {
    this.#up.delete(sessionId);
    this.#settle(sessionId, 'gone');
  }

  /** The hub stops: every wait ends with 'gone'. */
  stop(): void {
    for (const id of [...this.#waiters.keys()]) this.#settle(id, 'gone');
  }

  #settle(sessionId: string, r: HubReady): void {
    const list = this.#waiters.get(sessionId);
    this.#waiters.delete(sessionId);
    for (const w of [...(list ?? [])]) w(r);
  }
}
