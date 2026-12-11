/**
 * Which sessions' hub connections are up: an agent can call hub tools (report_to_parent …) only after its
 * MCP client listed them. Claude Code connects its MCP servers after it starts, so a task handed over at
 * once can arrive while the hub tools are still missing; the hub waits for this before giving it the task.
 */
export class HubConnections {
  readonly #up = new Set<string>();
  readonly #waiters = new Map<string, Array<() => void>>();

  /** The session's MCP client listed the hub tools. */
  mark(sessionId: string): void {
    this.#up.add(sessionId);
    for (const w of this.#waiters.get(sessionId)?.splice(0) ?? []) w();
    this.#waiters.delete(sessionId);
  }

  /** Resolves true once the session is connected, false after `timeoutMs` (the task goes out anyway). */
  ready(sessionId: string, timeoutMs: number): Promise<boolean> {
    if (this.#up.has(sessionId)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        const list = this.#waiters.get(sessionId);
        if (list) list.splice(list.indexOf(done) >>> 0, 1);
        resolve(false);
      }, timeoutMs);
      timer.unref?.();
      this.#waiters.set(sessionId, [...(this.#waiters.get(sessionId) ?? []), done]);
    });
  }

  forget(sessionId: string): void {
    this.#up.delete(sessionId);
    this.#waiters.delete(sessionId);
  }
}
