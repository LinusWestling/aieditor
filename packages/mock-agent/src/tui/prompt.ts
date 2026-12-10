/** The prompt box: what is typed or pasted, whether a paste merged into a draft, and Ctrl-S stash. */

export interface Submission {
  text: string;
  pasted: boolean;
  merged: boolean;
}

export class PromptBox {
  /** A draft that may precede a paste without counting as a merge (the daemon's long-paste lead). */
  readonly #lead: string;
  text = '';
  #pasted = false;
  #merged = false;
  #stash: string | null = null;

  constructor(lead: string) {
    this.#lead = lead;
  }

  type(ch: string): void {
    this.text += ch;
  }

  paste(text: string): void {
    // ARCHITECTURE §4.3 rule 6: the daemon types this one lead line before a long paste on
    // purpose (an empty box otherwise). Any other draft in front of a paste is a merge.
    if (this.text !== '' && this.text !== this.#lead) this.#merged = true;
    this.text += text;
    this.#pasted = true;
  }

  backspace(): void {
    this.text = this.text.slice(0, -1);
    if (this.text === '') this.#pasted = this.#merged = false;
  }

  /** Ctrl-S: set the draft aside until the next submission. */
  stash(): void {
    if (!this.text) return;
    this.#stash = this.text;
    this.text = '';
    this.#pasted = this.#merged = false;
  }

  /** Ctrl-C: clear the draft and every paste/stash flag. */
  reset(): void {
    this.text = '';
    this.#pasted = this.#merged = false;
    this.#stash = null;
  }

  /** Enter: empty the box; null when there was nothing to send. */
  take(): Submission | null {
    const sub = { text: this.text, pasted: this.#pasted, merged: this.#merged };
    this.text = '';
    this.#pasted = this.#merged = false;
    return sub.text.trim() === '' ? null : sub;
  }

  /** After a submission: bring a stashed draft back. */
  unstash(): void {
    if (this.#stash === null) return;
    this.text = this.#stash;
    this.#stash = null;
  }
}
