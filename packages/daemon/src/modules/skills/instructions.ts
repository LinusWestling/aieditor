import { createHash } from 'node:crypto';
import { readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { InstructionFileInfo } from '@aieditor/shared';
import { fail, RpcFailure } from '../../core/errors.ts';
import { resolveInside } from '../../core/paths.ts';

export const IMPORT_LINE = '@AGENTS.md';
export const APPEND_TEXT = `\n${IMPORT_LINE}\n`;
export type FixableFile = 'CLAUDE.md' | 'GEMINI.md';
const FILES: InstructionFileInfo['file'][] = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'];

export const hasImport = (text: string): boolean => text.split(/\r?\n/).some((l) => l.trim() === IMPORT_LINE);
export const digest = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Text after the fix: exactly `\n@AGENTS.md\n` appended (nothing blank in front of it for an empty file). */
export const withImport = (text: string): string => (text === '' ? `${IMPORT_LINE}\n` : text + APPEND_TEXT);

/** Unified diff for appending the import line to `file` currently holding `text`. Plain text, git-apply compatible. */
export function appendDiff(file: string, text: string): string {
  const next = withImport(text);
  const oldLines = text === '' ? [] : text.split('\n');
  const endsWithNl = text.endsWith('\n');
  if (endsWithNl) oldLines.pop(); // trailing empty piece after the final newline
  const added = next.slice(text.length).split('\n');
  added.pop(); // piece after the final newline
  const ctxStart = Math.max(0, oldLines.length - (endsWithNl || text === '' ? 3 : 4));
  const out: string[] = [`--- a/${file}`, `+++ b/${file}`];
  const body: string[] = [];
  let oldCount = 0;
  let newCount = 0;
  if (endsWithNl || text === '') {
    for (const l of oldLines.slice(ctxStart)) {
      body.push(` ${l}`);
      oldCount++;
      newCount++;
    }
    for (const l of added) {
      body.push(`+${l}`);
      newCount++;
    }
  } else {
    // The last line has no newline: it is rewritten (old one lacks the final newline marker).
    const last = oldLines[oldLines.length - 1] ?? '';
    for (const l of oldLines.slice(ctxStart, -1)) {
      body.push(` ${l}`);
      oldCount++;
      newCount++;
    }
    body.push(`-${last}`, '\\ No newline at end of file', `+${last}`);
    oldCount++;
    newCount++;
    for (const l of added.slice(1)) {
      body.push(`+${l}`);
      newCount++;
    }
  }
  const oldStart = oldCount === 0 ? 0 : ctxStart + 1;
  const newStart = ctxStart + 1;
  out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body);
  return `${out.join('\n')}\n`;
}

interface Read {
  exists: boolean;
  /** Real file path (inside the repo) or null when it is a link leaving the checkout. */
  real: string | null;
  text: string;
}

async function readInRepo(repoPath: string, file: string): Promise<Read> {
  let abs: string;
  try {
    abs = await resolveInside(repoPath, file);
  } catch (e) {
    if (e instanceof RpcFailure && e.code === 'forbidden') {
      return { exists: true, real: null, text: '' };
    }
    throw e;
  }
  try {
    const real = await realpath(abs);
    if (!(await stat(real)).isFile()) return { exists: true, real: null, text: '' };
    return { exists: true, real, text: await readFile(real, 'utf8') };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { exists: false, real: abs, text: '' };
    throw e;
  }
}

/** State of AGENTS.md / CLAUDE.md / GEMINI.md in the repo root, with the proposed fix. */
export async function inspectInstructions(
  repoPath: string,
): Promise<{ files: InstructionFileInfo[]; digests: Map<string, string> }> {
  const agents = await readInRepo(repoPath, 'AGENTS.md');
  const files: InstructionFileInfo[] = [];
  const digests = new Map<string, string>();
  for (const file of FILES) {
    if (file === 'AGENTS.md') {
      files.push({ file, exists: agents.exists, state: agents.exists ? 'canonical' : 'missing' });
      continue;
    }
    const r = await readInRepo(repoPath, file);
    if (!r.exists) {
      files.push({ file, exists: false, state: 'missing' });
      continue;
    }
    digests.set(file, digest(r.text));
    // A CLAUDE.md that is a link to AGENTS.md is AGENTS.md: nothing to import.
    const sameAsAgents = r.real !== null && agents.exists && agents.real === r.real;
    if (sameAsAgents || hasImport(r.text)) {
      files.push({ file, exists: true, state: 'imports' });
    } else if (r.real === null) {
      files.push({ file, exists: true, state: 'own-text' });
    } else {
      files.push({ file, exists: true, state: 'own-text', fix: appendDiff(file, r.text) });
    }
  }
  return { files, digests };
}

/** Append the import line to the repo's own CLAUDE.md/GEMINI.md. `expect` is the digest the UI was shown. */
export async function applyImportFix(repoPath: string, file: FixableFile, expect?: string): Promise<void> {
  const r = await readInRepo(repoPath, file);
  if (!r.exists) fail('not_found', `${file} does not exist; nothing to fix`);
  if (r.real === null) fail('forbidden', `${file} is not a regular file inside the repository`);
  if (hasImport(r.text)) return; // already fixed
  const agents = await readInRepo(repoPath, 'AGENTS.md');
  if (agents.exists && agents.real === r.real) return; // a link to AGENTS.md itself: never edit the canonical file
  if (expect !== undefined && expect !== digest(r.text)) {
    fail('conflict', `${file} changed since the diff was shown; review it again`);
  }
  const real = r.real as string;
  // Re-read right before writing so a change in between is never overwritten.
  if ((await readFile(real, 'utf8')) !== r.text) fail('conflict', `${file} changed while applying`);
  const tmp = path.join(path.dirname(real), `.${path.basename(real)}.${process.pid}.tmp`);
  const mode = (await stat(real)).mode & 0o777;
  await writeFile(tmp, withImport(r.text), { mode });
  await rename(tmp, real);
}
