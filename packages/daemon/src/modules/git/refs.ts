import type { GitBranch, GitOpResult } from '@aieditor/shared';
import { act, type RepoRef } from './action.ts';
import { git, runGit } from './runner.ts';

export async function hasHead(cwd: string): Promise<boolean> {
  return (await runGit(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])).exitCode === 0;
}

const FS = '\x1f';

export async function branches(repo: RepoRef): Promise<GitBranch[]> {
  const fmt = [
    '%(refname)',
    '%(refname:short)',
    '%(HEAD)',
    '%(upstream:short)',
    '%(upstream:track,nobracket)',
    '%(objectname)',
    '%(contents:subject)',
    '%(committerdate:iso-strict)',
    '%(worktreepath)',
  ].join('%1f');
  const out = await git(repo.path, [
    'for-each-ref',
    `--format=${fmt}`,
    '--sort=-committerdate',
    'refs/heads',
    'refs/remotes',
  ]);
  const res: GitBranch[] = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [ref = '', name = '', head, upstream, track, oid = '', subject = '', date = '', wt] =
      line.split(FS);
    const remote = ref.startsWith('refs/remotes/');
    if (remote && ref.endsWith('/HEAD')) continue;
    const b: GitBranch = { name, remote, current: head === '*' };
    if (upstream) b.upstream = upstream;
    const ahead = /ahead (\d+)/.exec(track ?? '');
    const behind = /behind (\d+)/.exec(track ?? '');
    if (upstream && !remote) {
      b.ahead = ahead ? Number(ahead[1]) : 0;
      b.behind = behind ? Number(behind[1]) : 0;
    }
    if (wt && !b.current) b.worktreePath = wt;
    if (oid) b.lastCommit = { oid, subject, date };
    res.push(b);
  }
  // Current first, then locals, then remotes (already newest first within each).
  return res.sort((a, b) => Number(b.current) - Number(a.current) || Number(a.remote) - Number(b.remote));
}

export async function checkout(repo: RepoRef, ref: string): Promise<GitOpResult> {
  const all = await branches(repo);
  const remote = all.find((b) => b.remote && b.name === ref);
  if (remote) {
    const local = ref.slice(ref.indexOf('/') + 1);
    const hasLocal = all.some((b) => !b.remote && b.name === local);
    if (!hasLocal) return act(repo, ['switch', '--track', ref]);
    return act(repo, ['switch', local]);
  }
  if (all.some((b) => !b.remote && b.name === ref)) return act(repo, ['switch', ref]);
  return act(repo, ['switch', '--detach', ref]);
}

export async function createBranch(
  repo: RepoRef,
  name: string,
  from?: string,
  doCheckout = true,
): Promise<GitOpResult> {
  const args = doCheckout ? ['switch', '-c', name] : ['branch', name];
  if (from) args.push(from);
  return act(repo, args);
}

export async function deleteBranch(repo: RepoRef, name: string, force = false): Promise<GitOpResult> {
  return act(repo, ['branch', force ? '-D' : '-d', '--', name]);
}
