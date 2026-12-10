import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { GitStatus } from '@aieditor/shared';
import type { RepoRef } from './action.ts';
import { git } from './runner.ts';
import { readStatus } from './status.ts';

const dirsCache = new Map<string, { gitDir: string; commonDir: string }>();

/** Absolute git dir and common dir (they differ in a linked worktree). */
export async function gitDirs(cwd: string): Promise<{ gitDir: string; commonDir: string }> {
  const hit = dirsCache.get(cwd);
  if (hit) return hit;
  const out = await git(cwd, [
    'rev-parse',
    '--path-format=absolute',
    '--absolute-git-dir',
    '--git-common-dir',
  ]);
  const [gitDir = '', commonDir = ''] = out.trim().split('\n');
  const v = { gitDir, commonDir };
  dirsCache.set(cwd, v);
  return v;
}

const mtimeIso = async (p: string): Promise<string | undefined> => {
  try {
    return (await stat(p)).mtime.toISOString();
  } catch {
    return undefined;
  }
};

/** Status + merge operation + last fetch time. This is what `git.status` and `git.changed` carry. */
export async function fullStatus(repo: RepoRef): Promise<GitStatus> {
  const status = await readStatus(repo.path, repo.id);
  const { gitDir, commonDir } = await gitDirs(repo.path);
  const has = async (f: string) => (await mtimeIso(path.join(gitDir, f))) !== undefined;
  let kind: NonNullable<GitStatus['operation']>['kind'] | undefined;
  if (await has('MERGE_HEAD')) kind = 'merge';
  else if ((await has('rebase-merge')) || (await has('rebase-apply'))) kind = 'rebase';
  else if (await has('CHERRY_PICK_HEAD')) kind = 'cherry-pick';
  else if (await has('REVERT_HEAD')) kind = 'revert';
  if (kind) {
    let message: string | undefined;
    if (kind === 'merge') {
      try {
        message = (await readFile(path.join(gitDir, 'MERGE_MSG'), 'utf8')).split('\n# ')[0]?.trim();
      } catch {}
    }
    status.operation = message ? { kind, message } : { kind };
  }
  const fetched = await mtimeIso(path.join(commonDir, 'FETCH_HEAD'));
  if (fetched) status.lastFetchAt = fetched;
  return status;
}

export async function isDirty(cwd: string): Promise<boolean> {
  return (await git(cwd, ['status', '--porcelain'])).trim().length > 0;
}
