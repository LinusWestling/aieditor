/**
 * Minimal terminal renderer for the fake Claude TUI: finished lines scroll up like the real CLI's
 * transcript, and a "live area" at the bottom (spinner, input box or dialog, status line) is
 * erased and redrawn in place.
 */
import type { Writable } from 'node:stream';

export const sgr = {
  dim: (s: string) => `\x1b[2m${s}\x1b[22m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
  red: (s: string) => `\x1b[31m${s}\x1b[39m`,
  green: (s: string) => `\x1b[32m${s}\x1b[39m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[39m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[39m`,
  orange: (s: string) => `\x1b[38;5;209m${s}\x1b[39m`,
};

/** Visible width (ANSI stripped). */
const ESC = String.fromCharCode(27);
const CSI = new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, 'g');
export const visible = (s: string) => s.replace(CSI, '');

export class Screen {
  #out: Writable;
  #live: string[] = [];
  #drawn = 0;

  constructor(out: Writable) {
    this.#out = out;
  }

  get columns(): number {
    const c = (this.#out as Writable & { columns?: number }).columns;
    return c && c > 20 ? c : 80;
  }

  rule(): string {
    return sgr.dim('─'.repeat(this.columns));
  }

  /** Print finished lines above the live area. */
  print(...lines: string[]): void {
    this.#erase();
    for (const l of lines) this.#out.write(`${l}\r\n`);
    this.#draw();
  }

  /** Replace the live area. */
  live(lines: string[]): void {
    this.#erase();
    this.#live = lines;
    this.#draw();
  }

  /** Clear everything (e.g. /clear). */
  clear(): void {
    this.#out.write('\x1b[2J\x1b[H');
    this.#drawn = 0;
    this.#draw();
  }

  #erase(): void {
    if (this.#drawn === 0) return;
    // Cursor sits at the end of the last live line: go to its start, up to the first one, clear down.
    this.#out.write(`\r${this.#drawn > 1 ? `\x1b[${this.#drawn - 1}A` : ''}\x1b[J`);
    this.#drawn = 0;
  }

  #draw(): void {
    if (this.#live.length === 0) return;
    // Long lines wrap; count the rows they really take so the next erase goes far enough.
    let rows = 0;
    for (const l of this.#live) rows += Math.max(1, Math.ceil(visible(l).length / this.columns));
    this.#out.write(this.#live.join('\r\n'));
    this.#drawn = rows;
  }
}
