import { spawn } from 'node:child_process';

export interface GitRunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  /** Human-readable command for the UI (cr-push-err shows it). */
  command: string;
}

export interface GitRunOptions {
  input?: string;
  /** Extra env (e.g. GIT_INDEX_FILE). The base env always disables prompts. */
  env?: Record<string, string>;
  signal?: AbortSignal;
}

const BASE_CONFIG = ['-c', 'core.quotepath=off', '-c', 'color.ui=false', '-c', 'core.fsmonitor=false'];

/**
 * Run git with an argv array (never a shell string). Prompts are disabled so a
 * credential request fails visibly instead of hanging the daemon. Optional locks
 * are off so status reads never block agents writing in the same checkout.
 */
export function runGit(cwd: string, args: string[], opts: GitRunOptions = {}): Promise<GitRunResult> {
  return runGitBuffer(cwd, args, opts).then((r) => ({ ...r, stdout: r.stdout.toString('utf8') }));
}

/** Like `runGit` but keeps stdout as raw bytes (file contents at a ref may be binary). */
export function runGitBuffer(
  cwd: string,
  args: string[],
  opts: GitRunOptions = {},
): Promise<Omit<GitRunResult, 'stdout'> & { stdout: Buffer }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...BASE_CONFIG, ...args], {
      cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
        LC_ALL: 'C',
        ...opts.env,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      signal: opts.signal,
      windowsHide: true,
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('error', reject);
    child.on('close', (code) =>
      resolve({
        stdout: Buffer.concat(out),
        stderr: Buffer.concat(err).toString('utf8'),
        exitCode: code ?? -1,
        command: `git ${args.join(' ')}`,
      }),
    );
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** Run git and throw `GitError` on a non-zero exit. */
export async function git(cwd: string, args: string[], opts?: GitRunOptions): Promise<string> {
  const r = await runGit(cwd, args, opts);
  if (r.exitCode !== 0) throw new GitError(r);
  return r.stdout;
}

export class GitError extends Error {
  readonly result: GitRunResult;
  constructor(result: GitRunResult) {
    super(result.stderr.trim() || `${result.command} exited with ${result.exitCode}`);
    this.result = result;
  }
}
