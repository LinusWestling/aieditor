import path from 'node:path';
import type { FileContent, GitCommit } from '@aieditor/shared';
import { fail } from '../../core/errors.ts';
import { resolveInside } from '../../core/paths.ts';
import type { RepoRef } from './action.ts';
import { hasHead } from './refs.ts';
import { git, runGitBuffer } from './runner.ts';

const FS = '\x1f';

export async function log(
  repo: RepoRef,
  q: {
    ref?: string | undefined;
    path?: string | undefined;
    limit?: number | undefined;
    skip?: number | undefined;
    all?: boolean | undefined;
  },
): Promise<GitCommit[]> {
  if (!(await hasHead(repo.path)) && !q.ref && !q.all) return [];
  const fmt = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%D', '%s', '%b'].join('%x1f');
  const args = ['log', `--format=${fmt}%x1e`, `-n`, String(q.limit ?? 100), `--skip=${q.skip ?? 0}`];
  if (q.all) args.push('--exclude=refs/stash', '--all');
  else if (q.ref) args.push(q.ref);
  if (q.path) {
    await resolveInside(repo.path, q.path);
    args.push('--', q.path);
  }
  const out = await git(repo.path, args);
  const res: GitCommit[] = [];
  for (const rec of out.split('\x1e')) {
    const r = rec.replace(/^\n/, '');
    if (!r.trim()) continue;
    const [
      oid = '',
      short = '',
      parents = '',
      author = '',
      email = '',
      date = '',
      refs = '',
      subject = '',
      body = '',
    ] = r.split(FS);
    const c: GitCommit = {
      oid,
      short,
      subject,
      author,
      email,
      date,
      parents: parents ? parents.split(' ') : [],
      refs: refs
        ? refs
            .split(', ')
            .map((x) => x.replace(/^HEAD -> /, ''))
            .filter((x) => x !== 'HEAD')
        : [],
    };
    if (body.trim()) c.body = body.trim();
    res.push(c);
  }
  return res;
}

const looksBinary = (b: Buffer): boolean => b.subarray(0, 8000).includes(0);

export async function showFile(repo: RepoRef, ref: string, rel: string): Promise<FileContent> {
  if (rel.includes('\0') || path.isAbsolute(rel) || rel.split('/').includes('..')) {
    fail('bad_request', 'invalid path');
  }
  const r = await runGitBuffer(repo.path, ['show', `${ref}:${rel}`]);
  if (r.exitCode !== 0) fail('not_found', `${rel} does not exist at ${ref}`);
  const binary = looksBinary(r.stdout);
  return {
    path: rel,
    content: binary ? '' : r.stdout.toString('utf8'),
    encoding: 'utf8',
    binary,
    size: r.stdout.length,
    mtimeMs: 0,
  };
}
