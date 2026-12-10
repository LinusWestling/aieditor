/**
 * Edit patches (agents contract): a small line diff (Myers, O(ND)) producing the unified patch on a tool card's
 * changes, and `reverseApply`, which undoes one (session.revertToolCall). Backends make them, sessions reverse them.
 * Gives up on a minimal diff past MAX_D edits and falls back to "replace everything".
 */
const MAX_D = 4000;
const CONTEXT = 3;

type Op = { t: ' ' | '-' | '+'; line: string };

const at = (v: Int32Array, i: number): number => v[i] ?? 0;

function splitLines(s: string): string[] {
  if (s === '') return [];
  const lines = s.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function myers(a: string[], b: string[]): Op[] | null {
  const n = a.length;
  const mm = b.length;
  const max = Math.min(n + mm, MAX_D);
  const offset = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    const nv = v.slice();
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && at(v, offset + k - 1) < at(v, offset + k + 1))) x = at(v, offset + k + 1);
      else x = at(v, offset + k - 1) + 1;
      let y = x - k;
      while (x < n && y < mm && a[x] === b[y]) {
        x++;
        y++;
      }
      nv[offset + k] = x;
      if (x >= n && y >= mm) {
        trace.push(nv);
        return backtrack(trace, a, b, offset, d);
      }
    }
    v = nv;
  }
  return null;
}

function backtrack(trace: Int32Array[], a: string[], b: string[], offset: number, dEnd: number): Op[] {
  const ops: Op[] = [];
  let x = a.length;
  let y = b.length;
  for (let d = dEnd; d > 0; d--) {
    const v = trace[d] as Int32Array;
    const k = x - y;
    const prevK = k === -d || (k !== d && at(v, offset + k - 1) < at(v, offset + k + 1)) ? k + 1 : k - 1;
    const prevX = at(v, offset + prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      ops.push({ t: ' ', line: a[x] ?? '' });
    }
    if (x === prevX) {
      y--;
      ops.push({ t: '+', line: b[y] ?? '' });
    } else {
      x--;
      ops.push({ t: '-', line: a[x] ?? '' });
    }
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    ops.push({ t: ' ', line: a[x] ?? '' });
  }
  return ops.reverse();
}

export interface PatchResult {
  patch: string;
  additions: number;
  deletions: number;
}

/** Unified diff of `oldText` → `newText` for display. `oldText` null = new file. */
export function unifiedPatch(path: string, oldText: string | null, newText: string): PatchResult {
  const a = splitLines(oldText ?? '');
  const b = splitLines(newText);
  const ops: Op[] = myers(a, b) ?? [
    ...a.map((line) => ({ t: '-' as const, line })),
    ...b.map((line) => ({ t: '+' as const, line })),
  ];
  let additions = 0;
  let deletions = 0;
  for (const o of ops) {
    if (o.t === '+') additions++;
    else if (o.t === '-') deletions++;
  }
  const header = `--- ${oldText === null ? '/dev/null' : `a/${path}`}\n+++ b/${path}\n`;
  const hunks: string[] = [];
  const op = (j: number): Op => ops[j] as Op;
  let i = 0;
  let aLine = 1;
  let bLine = 1;
  while (i < ops.length) {
    if (op(i).t === ' ') {
      i++;
      aLine++;
      bLine++;
      continue;
    }
    // Start a hunk with up to CONTEXT lines before.
    let start = i;
    let ctx = 0;
    while (start > 0 && op(start - 1).t === ' ' && ctx < CONTEXT) {
      start--;
      ctx++;
    }
    const hunkA = aLine - ctx;
    const hunkB = bLine - ctx;
    let end = i;
    let lastChange = i;
    while (end < ops.length) {
      if (op(end).t !== ' ') lastChange = end;
      else if (end - lastChange > CONTEXT * 2) break;
      end++;
    }
    end = Math.min(ops.length, lastChange + CONTEXT + 1);
    const body: string[] = [];
    let aCount = 0;
    let bCount = 0;
    for (let j = start; j < end; j++) {
      const o = op(j);
      body.push(`${o.t}${o.line}`);
      if (o.t !== '+') aCount++;
      if (o.t !== '-') bCount++;
    }
    for (let j = i; j < end; j++) {
      if (op(j).t !== '+') aLine++;
      if (op(j).t !== '-') bLine++;
    }
    hunks.push(
      `@@ -${aCount ? hunkA : hunkA - 1},${aCount} +${bCount ? hunkB : hunkB - 1},${bCount} @@\n${body.join('\n')}\n`,
    );
    i = end;
  }
  return { patch: hunks.length ? header + hunks.join('') : '', additions, deletions };
}

interface Hunk {
  newStart: number;
  /** Lines of the new side (context + added), in order. */
  newSide: string[];
  /** Lines of the old side (context + removed), in order. */
  oldSide: string[];
}

function parseHunks(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let cur: Hunk | null = null;
  for (const line of patch.split('\n')) {
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (m) {
      cur = { newStart: Number(m[1]), newSide: [], oldSide: [] };
      hunks.push(cur);
      continue;
    }
    if (!cur || line.startsWith('---') || line.startsWith('+++')) continue;
    const t = line[0];
    const body = line.slice(1);
    if (t === ' ') {
      cur.newSide.push(body);
      cur.oldSide.push(body);
    } else if (t === '+') cur.newSide.push(body);
    else if (t === '-') cur.oldSide.push(body);
  }
  return hunks;
}

const matchesAt = (lines: string[], at: number, seq: string[]) => {
  if (at < 0 || at + seq.length > lines.length) return false;
  for (let i = 0; i < seq.length; i++) if (lines[at + i] !== seq[i]) return false;
  return true;
};

/**
 * Undo one edit given its unified patch, on the file's *current* text (ag-revert).
 * Each hunk's new side must still be present (near where it was written); later edits elsewhere
 * in the file are kept. Returns null when later edits touched the same lines.
 * Returns `{ deleteFile: true }` when the edit created the file and it is unchanged since.
 */
export function reverseApply(current: string, patch: string): { text: string } | { deleteFile: true } | null {
  const isNew = /^--- \/dev\/null$/m.test(patch);
  const hunks = parseHunks(patch);
  const trailingNl = current.endsWith('\n') || current === '';
  const lines = splitLines(current);
  if (isNew) {
    const all = hunks.flatMap((h) => h.newSide);
    return all.length === lines.length && matchesAt(lines, 0, all) ? { deleteFile: true } : null;
  }
  // Bottom-up keeps earlier line numbers valid.
  for (const h of [...hunks].sort((a, b) => b.newStart - a.newStart)) {
    const expected = Math.max(0, h.newStart - 1);
    let found = -1;
    if (h.newSide.length === 0) found = Math.min(expected, lines.length);
    else {
      for (let d = 0; d <= lines.length; d++) {
        if (matchesAt(lines, expected - d, h.newSide)) {
          found = expected - d;
          break;
        }
        if (d > 0 && matchesAt(lines, expected + d, h.newSide)) {
          found = expected + d;
          break;
        }
        if (expected - d < 0 && expected + d > lines.length) break;
      }
    }
    if (found < 0) return null;
    lines.splice(found, h.newSide.length, ...h.oldSide);
  }
  const text = lines.join('\n') + (lines.length && trailingNl ? '\n' : '');
  return { text };
}
