import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

/** Throwaway git repo for module tests. Isolated from the user's git config. */
export async function tempRepo(): Promise<{
  dir: string;
  git: (...args: string[]) => string;
  write: (f: string, s: string) => Promise<void>;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aieditor-test-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'init.defaultBranch=main', ...args], {
      cwd: dir,
      env: GIT_ENV,
      encoding: 'utf8',
    });
  git('init', '-q');
  return {
    dir,
    git,
    write: (f, s) => writeFile(path.join(dir, f), s),
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}

export async function tempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'aieditor-data-'));
}
