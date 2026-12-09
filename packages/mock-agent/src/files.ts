/**
 * Real file edits in the session's cwd, so git status, diff cards, revert and Code review show
 * real changes. Edits only ever touch files inside cwd: absolute paths, `..` and symlinks that
 * leave the checkout are refused.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export class OutsideCwdError extends Error {}

/** Absolute path of `rel` inside `cwd`, or throws OutsideCwdError. */
export function insideCwd(cwd: string, rel: string): string {
  if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..') || rel.includes('\0'))
    throw new OutsideCwdError(`refusing path outside the checkout: ${rel}`);
  const root = realpathSync(cwd);
  const abs = path.join(root, rel);
  // Walk up to the deepest existing ancestor and make sure it resolves inside root.
  let probe = abs;
  while (!existsSync(probe)) probe = path.dirname(probe);
  const real = realpathSync(probe);
  if (real !== root && !real.startsWith(root + path.sep))
    throw new OutsideCwdError(`refusing path outside the checkout: ${rel}`);
  if (existsSync(abs) && lstatSync(abs).isSymbolicLink()) {
    const target = realpathSync(abs);
    if (!target.startsWith(root + path.sep))
      throw new OutsideCwdError(`refusing symlink out of the checkout: ${rel}`);
  }
  return path.join(cwd, rel);
}

export function readText(cwd: string, rel: string): string | null {
  const abs = insideCwd(cwd, rel);
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null;
}

export interface EditResult {
  abs: string;
  oldText: string | null;
  newText: string;
  additions: number;
  deletions: number;
  firstLine: number;
}

function countLines(s: string): number {
  return s === '' ? 0 : s.replace(/\n$/, '').split('\n').length;
}

/** Apply a scenario edit. `find` missing from the file → `replace` is appended (keeps reruns harmless). */
export function applyEdit(
  cwd: string,
  rel: string,
  edit: { find?: string; replace?: string; content?: string },
): EditResult {
  const abs = insideCwd(cwd, rel);
  const oldText = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  let newText: string;
  let firstLine = 1;
  let additions: number;
  let deletions: number;
  if (edit.content !== undefined) {
    newText = edit.content;
    additions = countLines(newText);
    deletions = oldText === null ? 0 : countLines(oldText);
  } else {
    const base = oldText ?? '';
    const replace = edit.replace ?? '';
    const at = edit.find ? base.indexOf(edit.find) : -1;
    if (edit.find && at >= 0) {
      newText = base.slice(0, at) + replace + base.slice(at + edit.find.length);
      firstLine = base.slice(0, at).split('\n').length;
      additions = countLines(replace);
      deletions = countLines(edit.find);
    } else {
      const sep = base === '' || base.endsWith('\n') ? '' : '\n';
      newText = `${base}${sep}${replace}${replace.endsWith('\n') ? '' : '\n'}`;
      firstLine = countLines(base) + 1;
      additions = countLines(replace);
      deletions = 0;
    }
  }
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, newText);
  return { abs, oldText, newText, additions, deletions, firstLine };
}

export function deleteFile(cwd: string, rel: string): { abs: string; oldText: string | null } {
  const abs = insideCwd(cwd, rel);
  const oldText = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  if (oldText !== null) rmSync(abs);
  return { abs, oldText };
}
