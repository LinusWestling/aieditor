import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tempDir } from './tmp.ts';

/**
 * One git policy for every test: a fixed identity and no user or system config, for the fixtures
 * and for the daemon's own git calls (which inherit process.env).
 */
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
});

export interface Repo {
  dir: string;
  ref: { id: string; path: string };
  git: (...args: string[]) => string;
  /** Write a file relative to the repo, creating parent dirs. */
  write: (f: string, s: string) => Promise<void>;
  /** Remove the repo now. It is removed after the test file anyway. */
  cleanup: () => Promise<void>;
}

const run = (cwd: string, args: string[]) =>
  execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], {
    cwd,
    encoding: 'utf8',
    env: process.env,
  });

function wrap(dir: string): Repo {
  return {
    dir,
    ref: { id: 'r', path: dir },
    git: (...a) => run(dir, a),
    write: async (f, s) => {
      await mkdir(path.dirname(path.join(dir, f)), { recursive: true });
      await writeFile(path.join(dir, f), s);
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

/** `git init` on `main`, no commits. */
export async function emptyRepo(): Promise<Repo> {
  const dir = await tempDir('aieditor-git-');
  run(dir, ['init', '-q']);
  return wrap(dir);
}

/** A fresh repo with one commit (by default a.txt). */
export async function newRepo(
  files: Record<string, string> = { 'a.txt': 'one\ntwo\nthree\n' },
): Promise<Repo> {
  const r = await emptyRepo();
  for (const [f, s] of Object.entries(files)) await r.write(f, s);
  r.git('add', '.');
  r.git('commit', '-qm', 'init');
  return r;
}

/** A bare "origin" plus two clones (`a`, `b`) that track it, each with the initial commit on main. */
export async function withRemote(): Promise<{ origin: string; a: Repo; b: Repo }> {
  const root = await tempDir('aieditor-remote-');
  const origin = path.join(root, 'origin.git');
  run(root, ['init', '-q', '--bare', origin]);
  const seed = await newRepo();
  seed.git('remote', 'add', 'origin', origin);
  seed.git('push', '-q', '-u', 'origin', 'main');
  const clone = (name: string) => {
    run(root, ['clone', '-q', origin, name]);
    return wrap(path.join(root, name));
  };
  return { origin, a: clone('a'), b: clone('b') };
}
