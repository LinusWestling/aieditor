/** One `<<<<<<<` … `>>>>>>>` block in a file with conflict markers (plain or diff3 style). */
export interface ConflictBlock {
  /** Line index (0-based) of the `<<<<<<<` line and of the `>>>>>>>` line, inclusive. */
  start: number;
  end: number;
  ours: string[];
  base: string[] | null;
  theirs: string[];
  oursLabel: string;
  theirsLabel: string;
}

const OPEN = /^<{7}(?: (.*))?$/;
const BASE = /^\|{7}(?: .*)?$/;
const MID = /^={7}$/;
const CLOSE = /^>{7}(?: (.*))?$/;

export function parseConflicts(text: string): ConflictBlock[] {
  const lines = text.split('\n');
  const blocks: ConflictBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const open = OPEN.exec(lines[i] ?? '');
    if (!open) {
      i++;
      continue;
    }
    const ours: string[] = [];
    const base: string[] = [];
    let theirs: string[] = [];
    let hasBase = false;
    let part: 'ours' | 'base' | 'theirs' = 'ours';
    let j = i + 1;
    let closed: RegExpExecArray | null = null;
    for (; j < lines.length; j++) {
      const l = lines[j] as string;
      if (part !== 'theirs' && BASE.test(l)) {
        part = 'base';
        hasBase = true;
      } else if (part !== 'theirs' && MID.test(l)) {
        part = 'theirs';
      } else if (part === 'theirs' && CLOSE.test(l)) {
        closed = CLOSE.exec(l);
        break;
      } else if (part === 'ours') ours.push(l);
      else if (part === 'base') base.push(l);
      else theirs.push(l);
    }
    if (!closed) break; // unterminated: leave the rest alone
    blocks.push({
      start: i,
      end: j,
      ours,
      base: hasBase ? base : null,
      theirs,
      oursLabel: open[1] ?? '',
      theirsLabel: closed[1] ?? '',
    });
    theirs = [];
    i = j + 1;
  }
  return blocks;
}

export type Take = 'ours' | 'theirs' | 'both';

/** Replace conflict block `index` by one side (or both, ours first). Other blocks are untouched. */
export function takeBlock(text: string, index: number, take: Take): string {
  const blocks = parseConflicts(text);
  const b = blocks[index];
  if (!b) return text;
  const lines = text.split('\n');
  const repl = take === 'ours' ? b.ours : take === 'theirs' ? b.theirs : [...b.ours, ...b.theirs];
  lines.splice(b.start, b.end - b.start + 1, ...repl);
  return lines.join('\n');
}

/** Resolve every remaining block the same way. */
export function takeAll(text: string, take: Take): string {
  let out = text;
  while (parseConflicts(out).length > 0) out = takeBlock(out, 0, take);
  return out;
}

/** The `n` lines of ordinary text before and after a block, for the Ours/Theirs side snippets. */
export function around(
  text: string,
  b: ConflictBlock,
  n = 3,
): { before: string[]; after: string[]; firstLine: number } {
  const lines = text.split('\n');
  const isMarker = (l: string) => OPEN.test(l) || BASE.test(l) || MID.test(l) || CLOSE.test(l);
  const before: string[] = [];
  for (let k = b.start - 1; k >= 0 && before.length < n; k--) {
    if (isMarker(lines[k] ?? '')) break;
    before.unshift(lines[k] as string);
  }
  const after: string[] = [];
  for (let k = b.end + 1; k < lines.length && after.length < n; k++) {
    if (isMarker(lines[k] ?? '')) break;
    after.push(lines[k] as string);
  }
  return { before, after, firstLine: b.start - before.length + 1 };
}
