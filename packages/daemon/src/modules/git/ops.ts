import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  ConflictFile,
  ConflictKind,
  FileContent,
  GitBranch,
  GitCommit,
  GitDiffFile,
  GitMergePreview,
  GitOpResult,
  GitStash,
  GitStatus,
} from '@aieditor/shared';
import { fail } from '../../core/errors.ts';
import { resolveInside } from '../../core/paths.ts';
import { buildPatch, type ParsedDiffFile, parseDiff, stripRaw } from './diff.ts';
import { type GitRunResult, git, runGit, runGitBuffer } from './runner.ts';
import { readStatus } from './status.ts';

const NET_TIMEOUT_MS = 120_000;
const MAX_UNTRACKED_DIFF = 1_000_000;

export interface RepoRef {
  id: string;
  path: string;
}

/* ------------------------------------------------------------------ status */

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

export async function opResult(repo: RepoRef, r: GitRunResult, display?: string): Promise<GitOpResult> {
  let status: GitStatus | undefined;
  try {
    status = await fullStatus(repo);
  } catch {}
  const out: GitOpResult = {
    ok: r.exitCode === 0,
    command: display ?? r.command,
    stdout: r.stdout.trimEnd(),
    stderr: r.stderr.trimEnd(),
    exitCode: r.exitCode,
  };
  if (status) out.status = status;
  return out;
}

/** Run a git write command and return the visible result (never throws on a non-zero exit). */
async function act(
  repo: RepoRef,
  args: string[],
  opts: { input?: string; net?: boolean; display?: string } = {},
): Promise<GitOpResult> {
  const run: Parameters<typeof runGit>[2] = {};
  if (opts.input !== undefined) run.input = opts.input;
  if (opts.net) run.signal = AbortSignal.timeout(NET_TIMEOUT_MS);
  let r: GitRunResult;
  try {
    r = await runGit(repo.path, args, run);
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    r = {
      stdout: '',
      stderr: timedOut ? `timed out after ${NET_TIMEOUT_MS / 1000} s` : String(e),
      exitCode: -1,
      command: `git ${args.join(' ')}`,
    };
  }
  return opResult(repo, r, opts.display);
}

export async function isDirty(cwd: string): Promise<boolean> {
  return (await git(cwd, ['status', '--porcelain'])).trim().length > 0;
}

/* -------------------------------------------------------------------- diff */

async function confineAll(root: string, paths: string[]): Promise<void> {
  for (const p of paths) await resolveInside(root, p);
}

async function untrackedDiff(cwd: string, rel: string): Promise<ParsedDiffFile | undefined> {
  const abs = path.join(cwd, rel);
  let size = 0;
  try {
    const st = await stat(abs);
    if (!st.isFile()) return undefined;
    size = st.size;
  } catch {
    return undefined;
  }
  if (size > MAX_UNTRACKED_DIFF) {
    return {
      path: rel,
      status: 'untracked',
      binary: true,
      additions: 0,
      deletions: 0,
      hunks: [],
      header: [],
      rawHunks: [],
    };
  }
  const r = await runGit(cwd, ['diff', '--no-index', '--no-color', '--', '/dev/null', rel]);
  const f = parseDiff(r.stdout)[0];
  if (!f) return undefined;
  f.path = rel;
  f.status = 'untracked';
  return f;
}

async function listUntracked(cwd: string, only?: string): Promise<string[]> {
  const args = ['ls-files', '--others', '--exclude-standard', '-z'];
  if (only) args.push('--', only);
  const out = await git(cwd, args);
  return out.split('\0').filter(Boolean);
}

export interface DiffQuery {
  path?: string | undefined;
  staged?: boolean | undefined;
  base?: string | undefined;
  contextLines?: number | undefined;
  commit?: string | undefined;
}

const DIFF_FLAGS = ['--no-color', '--no-ext-diff', '-M', '--src-prefix=a/', '--dst-prefix=b/'];

async function hasHead(cwd: string): Promise<boolean> {
  return (await runGit(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])).exitCode === 0;
}

export async function readDiff(repo: RepoRef, q: DiffQuery): Promise<ParsedDiffFile[]> {
  const cwd = repo.path;
  const ctx = [`-U${q.contextLines ?? 3}`];
  const pathspec: string[] = [];
  if (q.path) {
    await resolveInside(cwd, q.path);
    pathspec.push('--', q.path);
  }
  if (q.commit) {
    const parents = (await git(cwd, ['rev-list', '--parents', '-n', '1', q.commit])).trim().split(' ');
    const parent = parents[1];
    // A root commit has no parent: diff-tree --root compares it with the empty tree.
    const out = parent
      ? await git(cwd, ['diff', ...DIFF_FLAGS, ...ctx, parent, q.commit, ...pathspec])
      : await git(cwd, [
          'diff-tree',
          '-p',
          '--root',
          '--no-commit-id',
          ...DIFF_FLAGS,
          ...ctx,
          q.commit,
          ...pathspec,
        ]);
    return parseDiff(out);
  }
  if (q.base) {
    const mb = await runGit(cwd, ['merge-base', q.base, 'HEAD']);
    const from = mb.exitCode === 0 ? mb.stdout.trim() : q.base;
    return parseDiff(await git(cwd, ['diff', ...DIFF_FLAGS, ...ctx, from, ...pathspec]));
  }
  if (q.staged) {
    return parseDiff(await git(cwd, ['diff', '--cached', ...DIFF_FLAGS, ...ctx, ...pathspec]));
  }
  const files = parseDiff(await git(cwd, ['diff', ...DIFF_FLAGS, ...ctx, ...pathspec]));
  for (const rel of await listUntracked(cwd, q.path)) {
    const f = await untrackedDiff(cwd, rel);
    if (f) files.push(f);
  }
  return files;
}

export async function diffFiles(repo: RepoRef, q: DiffQuery): Promise<GitDiffFile[]> {
  return (await readDiff(repo, q)).map(stripRaw);
}

/* ---------------------------------------------- stage / unstage / discard */

interface HunkSel {
  path: string;
  hunkIds: string[];
}

async function applyHunks(
  repo: RepoRef,
  sels: HunkSel[],
  mode: 'stage' | 'unstage' | 'discard',
): Promise<GitOpResult> {
  const query: DiffQuery = mode === 'unstage' ? { staged: true } : {};
  const flags =
    mode === 'stage' ? ['--cached'] : mode === 'unstage' ? ['--cached', '--reverse'] : ['--reverse'];
  const display = `git apply ${flags.join(' ')} (${sels.reduce((n, s) => n + s.hunkIds.length, 0)} hunk${
    sels.reduce((n, s) => n + s.hunkIds.length, 0) === 1 ? '' : 's'
  })`;
  let last: GitRunResult | undefined;
  for (const sel of sels) {
    const [file] = await readDiff(repo, { ...query, path: sel.path });
    if (!file || file.status === 'untracked') {
      return fail(
        'conflict',
        `${sel.path}: no ${mode === 'unstage' ? 'staged' : 'unstaged'} changes to select from`,
      );
    }
    const known = new Set(file.hunks.map((h) => h.id));
    const missing = sel.hunkIds.filter((id) => !known.has(id));
    if (missing.length) fail('conflict', `${sel.path}: the file changed since the diff was loaded, refresh`);
    const patch = buildPatch(file, sel.hunkIds);
    last = await runGit(repo.path, ['apply', ...flags, '--whitespace=nowarn', '-'], { input: patch });
    if (last.exitCode !== 0) return opResult(repo, last, display);
  }
  return opResult(repo, last ?? { stdout: '', stderr: '', exitCode: 0, command: 'git apply' }, display);
}

export async function stage(repo: RepoRef, paths?: string[], hunks?: HunkSel[]): Promise<GitOpResult> {
  if (hunks?.length) return applyHunks(repo, hunks, 'stage');
  if (paths?.length) {
    await confineAll(repo.path, paths);
    return act(repo, ['add', '--', ...paths]);
  }
  return act(repo, ['add', '-A']);
}

export async function unstage(repo: RepoRef, paths?: string[], hunks?: HunkSel[]): Promise<GitOpResult> {
  if (hunks?.length) return applyHunks(repo, hunks, 'unstage');
  if (paths?.length) {
    await confineAll(repo.path, paths);
    return act(repo, ['reset', '-q', '--', ...paths]);
  }
  return act(repo, ['reset', '-q']);
}

export async function discard(repo: RepoRef, paths?: string[], hunks?: HunkSel[]): Promise<GitOpResult> {
  if (hunks?.length) return applyHunks(repo, hunks, 'discard');
  if (paths?.length) {
    await confineAll(repo.path, paths);
    const untracked = new Set(await listUntracked(repo.path));
    const isUntracked = (p: string) => untracked.has(p) || [...untracked].some((u) => u.startsWith(`${p}/`));
    const clean = paths.filter(isUntracked);
    const restore = paths.filter((p) => !isUntracked(p));
    let res: GitOpResult | undefined;
    if (restore.length) {
      res = await act(repo, ['restore', '--', ...restore]);
      if (!res.ok) return res;
    }
    if (clean.length) res = await act(repo, ['clean', '-fd', '--', ...clean]);
    return res ?? act(repo, ['status', '--short']);
  }
  // Discard everything: staged and unstaged changes and untracked files (not ignored files).
  const reset = (await hasHead(repo.path)) ? await act(repo, ['reset', '--hard', 'HEAD']) : undefined;
  if (reset && !reset.ok) return reset;
  return act(repo, ['clean', '-fd']);
}

/* -------------------------------------------------------- commit / remotes */

export async function commit(
  repo: RepoRef,
  message: string,
  opts: { all?: boolean | undefined; amend?: boolean | undefined },
): Promise<GitOpResult> {
  const args = ['commit'];
  if (opts.all) args.push('-a');
  if (opts.amend) args.push('--amend');
  args.push('-F', '-');
  return act(repo, args, { input: message, display: `git ${args.slice(0, -2).join(' ')}`.trim() });
}

export const fetchRemote = (repo: RepoRef, remote?: string): Promise<GitOpResult> =>
  act(repo, ['fetch', '--prune', ...(remote ? [remote] : [])], { net: true });

export const pull = (repo: RepoRef, ffOnly?: boolean): Promise<GitOpResult> =>
  act(repo, ['pull', ffOnly ? '--ff-only' : '--no-rebase', '--no-edit'], {
    net: true,
    display: ffOnly ? 'git pull --ff-only' : 'git pull',
  });

export async function push(
  repo: RepoRef,
  opts: { setUpstream?: boolean | undefined; remote?: string | undefined },
) {
  const args = ['push'];
  if (opts.setUpstream) {
    const head = await git(repo.path, ['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '');
    if (!head.trim()) fail('bad_request', 'cannot set an upstream on a detached HEAD');
    args.push('-u', opts.remote ?? 'origin', head.trim());
  } else if (opts.remote) {
    args.push(opts.remote);
  }
  // Never force: there is deliberately no force flag (D10).
  return act(repo, args, { net: true });
}

/* -------------------------------------------------------------- branches */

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

/* ------------------------------------------------------------ log / show */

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

/* ----------------------------------------------------------------- stash */

export async function stashList(repo: RepoRef): Promise<GitStash[]> {
  const out = await git(repo.path, ['stash', 'list', '--format=%gd%x1f%gs%x1f%cI']);
  const res: GitStash[] = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [ref = '', msg = '', date = ''] = line.split(FS);
    const idx = /\{(\d+)\}/.exec(ref);
    res.push({
      index: idx ? Number(idx[1]) : res.length,
      ref,
      message: msg.replace(/^On [^:]+: /, ''),
      date,
    });
  }
  return res;
}

export const stashPush = (
  repo: RepoRef,
  message?: string,
  includeUntracked?: boolean,
): Promise<GitOpResult> => {
  const args = ['stash', 'push'];
  if (includeUntracked) args.push('-u');
  if (message) args.push('-m', message);
  return act(repo, args);
};
export const stashPop = (repo: RepoRef, index: number) => act(repo, ['stash', 'pop', `stash@{${index}}`]);
export const stashApply = (repo: RepoRef, index: number) => act(repo, ['stash', 'apply', `stash@{${index}}`]);
export const stashDrop = (repo: RepoRef, index: number) => act(repo, ['stash', 'drop', `stash@{${index}}`]);

/* ----------------------------------------------------------------- merge */

export const merge = (repo: RepoRef, ref: string) => act(repo, ['merge', '--no-edit', ref]);
export const mergeAbort = (repo: RepoRef) => act(repo, ['merge', '--abort']);

export async function mergePreview(repo: RepoRef, ref: string): Promise<GitMergePreview> {
  const cwd = repo.path;
  const verify = await runGit(cwd, ['rev-parse', '--verify', '-q', `${ref}^{commit}`]);
  if (verify.exitCode !== 0) fail('not_found', `unknown ref ${ref}`);
  const isAnc = async (a: string, b: string) =>
    (await runGit(cwd, ['merge-base', '--is-ancestor', a, b])).exitCode === 0;
  const upToDate = await isAnc(ref, 'HEAD');
  const fastForward = !upToDate && (await isAnc('HEAD', ref));
  const commits = Number((await git(cwd, ['rev-list', '--count', `HEAD..${ref}`])).trim());
  const names = (await git(cwd, ['diff', '--name-only', `HEAD...${ref}`])).split('\n').filter(Boolean);
  let conflicts: string[] = [];
  let predicted = true;
  if (!upToDate && !fastForward) {
    const r = await runGit(cwd, ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', ref]);
    if (r.exitCode === 1) {
      conflicts = r.stdout.split('\n').slice(1).filter(Boolean);
    } else if (r.exitCode !== 0) {
      predicted = false;
    }
  }
  return { ref, commits, filesChanged: names.length, conflicts, upToDate, fastForward, predicted };
}

function conflictKind(st: Set<number>): ConflictKind {
  const sig = [1, 2, 3].map((n) => (st.has(n) ? n : '-')).join('');
  const map: Record<string, ConflictKind> = {
    '123': 'both-modified',
    '-23': 'both-added',
    '1-3': 'deleted-by-us',
    '12-': 'deleted-by-them',
    '-2-': 'added-by-us',
    '--3': 'added-by-them',
    '1--': 'both-deleted',
  };
  return map[sig] ?? 'both-modified';
}

async function stageContent(cwd: string, stage: 1 | 2 | 3, rel: string): Promise<string | null> {
  const r = await runGitBuffer(cwd, ['show', `:${stage}:${rel}`]);
  return r.exitCode === 0 ? r.stdout.toString('utf8') : null;
}

export async function conflicts(repo: RepoRef): Promise<ConflictFile[]> {
  const out = await git(repo.path, ['ls-files', '-u', '-z']);
  const stages = new Map<string, Set<number>>();
  for (const rec of out.split('\0')) {
    if (!rec) continue;
    const m = /^\d+ [0-9a-f]+ (\d)\t(.*)$/s.exec(rec);
    if (!m) continue;
    const p = m[2] as string;
    if (!stages.has(p)) stages.set(p, new Set());
    stages.get(p)?.add(Number(m[1]));
  }
  const res: ConflictFile[] = [];
  for (const [p, st] of stages) {
    let merged = '';
    try {
      merged = await readFile(await resolveInside(repo.path, p), 'utf8');
    } catch {}
    res.push({
      path: p,
      kind: conflictKind(st),
      base: await stageContent(repo.path, 1, p),
      ours: await stageContent(repo.path, 2, p),
      theirs: await stageContent(repo.path, 3, p),
      merged,
    });
  }
  return res;
}

/** Write the resolved content of one conflicted file and mark it resolved (`git add`). */
export async function resolve(
  repo: RepoRef,
  rel: string,
  content: string,
  remove?: boolean,
): Promise<GitOpResult> {
  const abs = await resolveInside(repo.path, rel);
  if (remove) return act(repo, ['rm', '-q', '--', rel], { display: `git rm ${rel}` });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(abs, content, 'utf8');
  return act(repo, ['add', '--', rel], { display: `git add ${rel}` });
}
