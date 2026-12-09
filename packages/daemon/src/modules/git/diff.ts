import { createHash } from 'node:crypto';
import type { DiffHunk, DiffLine, GitDiffFile, GitFileState } from '@aieditor/shared';

/** A parsed file diff plus the raw patch text needed to stage, unstage or discard single hunks. */
export interface ParsedDiffFile extends GitDiffFile {
  /** Patch header: `diff --git` … up to (not including) the first `@@`. */
  header: string[];
  /** Raw hunk text (the `@@` line and its body), aligned with `hunks`. */
  rawHunks: string[][];
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

const unquote = (p: string): string => {
  if (!p.startsWith('"')) return p;
  try {
    return JSON.parse(p) as string;
  } catch {
    return p.slice(1, -1);
  }
};

/** Parse the output of `git diff` (any mode). Pure, so it is unit-tested without git. */
export function parseDiff(raw: string): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [];
  const lines = raw.split('\n');
  if (lines.at(-1) === '') lines.pop();
  let cur: ParsedDiffFile | undefined;
  let hunk: { rec: DiffHunk; rawLines: string[]; oldNo: number; newNo: number } | undefined;
  const used = new Set<string>();

  const closeHunk = () => {
    if (!cur || !hunk) return;
    const base = createHash('sha1').update(hunk.rawLines.join('\n')).digest('hex').slice(0, 10);
    let id = base;
    for (let n = 2; used.has(`${cur.path}\0${id}`); n++) id = `${base}-${n}`;
    used.add(`${cur.path}\0${id}`);
    hunk.rec.id = id;
    cur.hunks.push(hunk.rec);
    cur.rawHunks.push(hunk.rawLines);
    hunk = undefined;
  };
  const closeFile = () => {
    closeHunk();
    if (cur) files.push(cur);
    cur = undefined;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      closeFile();
      const m = /^diff --git (?:"?a\/(.*?)"?) (?:"?b\/(.*?)"?)$/.exec(line);
      cur = {
        path: unquote(m?.[2] ?? m?.[1] ?? ''),
        status: 'modified',
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
        header: [line],
        rawHunks: [],
      };
      continue;
    }
    if (!cur) continue;
    if (!hunk) {
      const m = HUNK_RE.exec(line);
      if (!m) {
        cur.header.push(line);
        if (line.startsWith('new file mode')) cur.status = 'added';
        else if (line.startsWith('deleted file mode')) cur.status = 'deleted';
        else if (line.startsWith('rename from ')) {
          cur.status = 'renamed';
          cur.oldPath = unquote(line.slice(12));
        } else if (line.startsWith('rename to ')) cur.path = unquote(line.slice(10));
        else if (line.startsWith('copy from ')) {
          cur.status = 'copied';
          cur.oldPath = unquote(line.slice(10));
        } else if (line.startsWith('copy to ')) cur.path = unquote(line.slice(8));
        else if (line.startsWith('+++ b/')) cur.path = unquote(line.slice(6));
        else if (line.startsWith('--- a/') && cur.status === 'deleted') cur.path = unquote(line.slice(6));
        else if (line.startsWith('Binary files') || line.startsWith('GIT binary patch')) cur.binary = true;
        continue;
      }
    }
    const m = HUNK_RE.exec(line);
    if (m) {
      // A hunk header never appears inside a body: body lines start with ' ', '+', '-' or '\\'.
      closeHunk();
      const oldStart = Number(m[1]);
      const newStart = Number(m[3]);
      hunk = {
        rec: {
          id: '',
          header: line,
          oldStart,
          oldLines: m[2] === undefined ? 1 : Number(m[2]),
          newStart,
          newLines: m[4] === undefined ? 1 : Number(m[4]),
          lines: [],
        },
        rawLines: [line],
        oldNo: oldStart,
        newNo: newStart,
      };
      continue;
    }
    if (!hunk) continue;
    hunk.rawLines.push(line);
    const mark = line[0];
    const text = line.slice(1);
    let dl: DiffLine;
    if (mark === '+') {
      dl = { kind: 'add', text, newNo: hunk.newNo++ };
      cur.additions++;
    } else if (mark === '-') {
      dl = { kind: 'del', text, oldNo: hunk.oldNo++ };
      cur.deletions++;
    } else if (mark === '\\') {
      dl = { kind: 'meta', text: line.slice(2) };
    } else {
      dl = { kind: 'context', text, oldNo: hunk.oldNo++, newNo: hunk.newNo++ };
    }
    hunk.rec.lines.push(dl);
  }
  closeFile();
  return files;
}

export function stripRaw(f: ParsedDiffFile): GitDiffFile {
  const { header: _h, rawHunks: _r, ...rest } = f;
  return rest;
}

/** The hunk header text that follows `@@ … @@` (function name), for the hunk bar label. */
export function hunkLabel(h: DiffHunk): string {
  const m = HUNK_RE.exec(h.header);
  return m?.[5] ?? '';
}

/** Build a patch with only the selected hunks of one file, for `git apply [--reverse] [--cached]`. */
export function buildPatch(file: ParsedDiffFile, hunkIds: string[]): string {
  const want = new Set(hunkIds);
  const body: string[] = [];
  file.hunks.forEach((h, i) => {
    if (want.has(h.id)) body.push(...(file.rawHunks[i] ?? []));
  });
  return `${[...file.header, ...body].join('\n')}\n`;
}

/** Map a git diff status letter state for display parity with status entries. */
export const stateOf = (f: ParsedDiffFile): GitFileState => f.status;
