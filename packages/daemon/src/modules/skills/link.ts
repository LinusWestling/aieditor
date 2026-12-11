import { lstat, mkdir, readFile, rename, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { APP_NAME, LEGACY_APP_NAMES } from '@aieditor/shared';
import { fail } from '../../core/errors.ts';
import { git } from '../git/runner.ts';
import { claudeStateOf, linkTarget } from './scan.ts';

/** Directory link flavour: junctions on Windows (no admin needed, absolute local targets), plain dir symlinks elsewhere. */
export const linkTypeFor = (platform: NodeJS.Platform): 'junction' | 'dir' =>
  platform === 'win32' ? 'junction' : 'dir';

/** Create ONE link `linkPath` -> `target` (an absolute skill folder). EEXIST means somebody else is there. */
export async function createDirLink(
  target: string,
  linkPath: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  try {
    await symlink(target, linkPath, linkTypeFor(platform));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
      fail('conflict', `${path.basename(linkPath)} already exists in the Claude skills folder`);
    }
    throw e;
  }
}

/** A real directory at `dir`, created if needed. Refuses to write through a link someone else made. */
async function ensureRealDir(dir: string, what: string): Promise<void> {
  try {
    const st = await lstat(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      fail(
        'conflict',
        `${what} is a link or not a folder; link skills into it yourself or make it a real folder`,
      );
    }
    return;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  await mkdir(dir, { recursive: true });
}

/** Link `<claudeSkills>/<name>` to `skillDir`. Idempotent when our link is already there. */
export async function linkSkill(claudeSkills: string, name: string, skillDir: string): Promise<boolean> {
  const state = await claudeStateOf(claudeSkills, name, skillDir);
  if (state === 'linked') return false;
  if (state === 'conflict') {
    fail(
      'conflict',
      `.claude/skills/${name} already exists and is not a link to this skill; not replacing it`,
    );
  }
  // The config folder may be absent or a dotfiles link; `skills` inside it must be a real folder.
  await mkdir(path.dirname(claudeSkills), { recursive: true });
  await ensureRealDir(claudeSkills, 'the Claude skills folder');
  await createDirLink(skillDir, path.join(claudeSkills, name));
  return true;
}

/** Remove `<claudeSkills>/<name>` only when it is a link into our skill folder. */
export async function unlinkSkill(claudeSkills: string, name: string, skillDir: string): Promise<boolean> {
  const at = path.join(claudeSkills, name);
  let st: Awaited<ReturnType<typeof lstat>>;
  try {
    st = await lstat(at);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw e;
  }
  if (!st.isSymbolicLink()) {
    fail('conflict', `.claude/skills/${name} is a real folder, not our link; not removing it`);
  }
  const into = path.resolve(skillDir);
  const target = await linkTarget(at);
  const ours = target === into || target.startsWith(into + path.sep);
  if (!ours && (await claudeStateOf(claudeSkills, name, skillDir)) !== 'linked') {
    fail('conflict', `.claude/skills/${name} points somewhere else; not removing it`);
  }
  // Removes the link itself, never what it points at (junctions may need rmdir).
  await unlink(at).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'EPERM' || e.code === 'EISDIR') return rmdir(at);
    throw e;
  });
  return true;
}

/* ---------------- .git/info/exclude ---------------- */

export const EXCLUDE_MARKER = `# ${APP_NAME} skill links`;
/** Our marker under any name, so a block written before a rename (D41) is found and reused. */
const isMarker = (l: string | undefined): boolean =>
  l === EXCLUDE_MARKER || LEGACY_APP_NAMES.some((n) => l === `# ${n} skill links`);
const LINK_LINE_PREFIX = '/.claude/skills/';

export const excludeLineFor = (name: string): string => `${LINK_LINE_PREFIX}${name}`;

/** The real info/exclude of this checkout (a worktree shares the main repo's). */
export async function excludeFile(repoPath: string): Promise<string> {
  const out = (await git(repoPath, ['rev-parse', '--git-path', 'info/exclude'])).trim();
  return path.resolve(repoPath, out);
}

async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw e;
  }
}

async function writeText(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/** Pure: add `line` under our marker (created at the end if absent). Returns the same text if already listed. */
export function addExcludeLine(text: string, line: string): string {
  const lines = text === '' ? [] : text.replace(/\n$/, '').split('\n');
  if (lines.includes(line)) return text;
  const at = lines.findIndex(isMarker);
  if (at < 0) {
    lines.push(EXCLUDE_MARKER, line);
  } else {
    let end = at + 1;
    while (end < lines.length && (lines[end] ?? '').startsWith(LINK_LINE_PREFIX)) end++;
    lines.splice(end, 0, line);
  }
  return `${lines.join('\n')}\n`;
}

/** Pure: drop `line`; drop the marker too when none of our lines remain below it. */
export function removeExcludeLine(text: string, line: string): string {
  if (!text.split('\n').includes(line)) return text;
  const lines = text.replace(/\n$/, '').split('\n');
  const kept = lines.filter((l) => l !== line);
  const at = kept.findIndex(isMarker);
  if (at >= 0 && !(kept[at + 1] ?? '').startsWith(LINK_LINE_PREFIX)) kept.splice(at, 1);
  return kept.length === 0 ? '' : `${kept.join('\n')}\n`;
}

export async function addToExclude(repoPath: string, name: string): Promise<void> {
  const file = await excludeFile(repoPath);
  const before = await readText(file);
  const after = addExcludeLine(before, excludeLineFor(name));
  if (after !== before) await writeText(file, after);
}

export async function removeFromExclude(repoPath: string, name: string): Promise<void> {
  const file = await excludeFile(repoPath);
  const before = await readText(file);
  const after = removeExcludeLine(before, excludeLineFor(name));
  if (after !== before) await writeText(file, after);
}
