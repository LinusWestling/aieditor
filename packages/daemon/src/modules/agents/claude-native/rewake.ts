/**
 * Hub messages for native Claude (§4.5): never typed, held until the asyncRewake hook's long-poll
 * picks them up. One waiter at a time.
 */
export class HubRewake {
  readonly #queue: string[] = [];
  #waiter: ((r: string | null | 'gone') => void) | null = null;
  readonly #pollMs: number;

  constructor(pollMs: number) {
    this.#pollMs = pollMs;
  }

  push(text: string): void {
    this.#queue.push(text);
    if (!this.#waiter || !this.#queue.length) return;
    this.#waiter(this.#queue.splice(0).join('\n\n'));
  }

  /** The queued messages, or the next one; null when the poll times out, 'gone' when retired. */
  async wait(signal: AbortSignal): Promise<string | null | 'gone'> {
    if (this.#queue.length) return this.#queue.splice(0).join('\n\n');
    // SessionStart and every Stop start a new waiter; the older one retires.
    this.#waiter?.('gone');
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish(null), this.#pollMs);
      const finish = (r: string | null | 'gone') => {
        clearTimeout(timer);
        if (this.#waiter === finish) this.#waiter = null;
        resolve(r);
      };
      signal.addEventListener('abort', () => finish('gone'));
      this.#waiter = finish;
    });
  }

  close(): void {
    this.#waiter?.('gone');
    this.#waiter = null;
  }
}
