/**
 * Turns raw PTY input into events. Bracketed paste (`ESC[200~ … ESC[201~`) arrives as one `paste`
 * event; everything else is keys. One `data` chunk of plain text longer than PLAIN_CHUNK_LIMIT is
 * cut like the real TUI does with unbracketed writes (research: 1,500 chars arrived as 493).
 */
export type KeyEvent =
  | { type: 'char'; ch: string; chunk: number }
  | { type: 'paste'; text: string }
  | { type: 'enter' }
  | { type: 'backspace' }
  | { type: 'esc' }
  | { type: 'up' }
  | { type: 'down' }
  | { type: 'tab' }
  | { type: 'backtab' }
  | { type: 'ctrl'; key: string }
  | { type: 'truncated'; sent: number; kept: number };

export const PLAIN_CHUNK_LIMIT = 512;
export const PLAIN_KEPT = 493;

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';

export class KeyParser {
  #paste: string | null = null;
  #pending = '';

  feed(data: string): KeyEvent[] {
    const out: KeyEvent[] = [];
    let s = this.#pending + data;
    this.#pending = '';
    // Plain (unbracketed) text chunk: count only printable characters outside paste markers.
    const plain = s.includes(PASTE_START) || this.#paste !== null ? 0 : printable(s);
    let keptChars = 0;
    while (s.length > 0) {
      if (this.#paste !== null) {
        const end = s.indexOf(PASTE_END);
        if (end < 0) {
          // Keep a possible partial end marker for the next chunk.
          const keep = partialSuffix(s, PASTE_END);
          this.#paste += s.slice(0, s.length - keep);
          this.#pending = s.slice(s.length - keep);
          return out;
        }
        this.#paste += s.slice(0, end);
        out.push({ type: 'paste', text: this.#paste });
        this.#paste = null;
        s = s.slice(end + PASTE_END.length);
        continue;
      }
      if (s.startsWith(PASTE_START)) {
        this.#paste = '';
        s = s.slice(PASTE_START.length);
        continue;
      }
      if (s[0] === '\x1b') {
        if (s.length === 1) {
          out.push({ type: 'esc' });
          s = '';
          continue;
        }
        const m = s.slice(1).match(/^\[([0-9;~]*)([A-Za-z~])/);
        if (m) {
          if (m[2] === 'A') out.push({ type: 'up' });
          else if (m[2] === 'B') out.push({ type: 'down' });
          else if (m[2] === 'Z') out.push({ type: 'backtab' });
          // ESC[200~ is handled above; other sequences are ignored.
          s = s.slice(m[0].length + 1);
          continue;
        }
        if (PASTE_START.startsWith(s)) {
          this.#pending = s;
          return out;
        }
        out.push({ type: 'esc' });
        s = s.slice(1);
        continue;
      }
      const ch = s[0] as string;
      s = s.slice(1);
      if (ch === '\r' || ch === '\n') out.push({ type: 'enter' });
      else if (ch === '\x7f' || ch === '\b') out.push({ type: 'backspace' });
      else if (ch === '\t') out.push({ type: 'tab' });
      else if (ch < ' ') out.push({ type: 'ctrl', key: String.fromCharCode(ch.charCodeAt(0) + 96) });
      else {
        if (plain > PLAIN_CHUNK_LIMIT && keptChars >= PLAIN_KEPT) continue;
        keptChars++;
        out.push({ type: 'char', ch, chunk: plain });
      }
    }
    if (plain > PLAIN_CHUNK_LIMIT) out.push({ type: 'truncated', sent: plain, kept: PLAIN_KEPT });
    return out;
  }
}

function partialSuffix(s: string, marker: string): number {
  for (let n = Math.min(marker.length - 1, s.length); n > 0; n--)
    if (marker.startsWith(s.slice(-n))) return n;
  return 0;
}

/** Characters that are neither C0 controls nor DEL. */
export function printable(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0x20 && c !== 0x7f) n++;
  }
  return n;
}

/** True when `s` has a control character other than newline and tab. */
export function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c < 0x20 && c !== 0x0a && c !== 0x09) || c === 0x7f) return true;
  }
  return false;
}
