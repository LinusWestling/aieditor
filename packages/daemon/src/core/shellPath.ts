import { execFile } from 'node:child_process';
import path from 'node:path';

/**
 * A macOS or Linux app started from Finder, the Dock or a launcher gets only the system PATH, so CLIs
 * installed under the user's home (npm, Homebrew, nvm …) look "not installed". Ask the user's own shell
 * for its PATH, once at startup, so every child process inherits it.
 */
const MARK = '__SHELL_ENV__';

export async function adoptShellPath(env: NodeJS.ProcessEnv = process.env, timeoutMs = 5_000): Promise<void> {
  if (process.platform === 'win32') return;
  const shell = env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  const out = await new Promise<string>((resolve) => {
    // Login and interactive: PATH is often set in .zshrc/.bashrc. The markers skip anything rc files print.
    const child = execFile(
      shell,
      ['-ilc', `echo ${MARK}; /usr/bin/env; echo ${MARK}`],
      { env, timeout: timeoutMs, killSignal: 'SIGKILL', encoding: 'utf8' },
      // A failing rc file can set the exit code after PATH was already printed: read stdout either way.
      (_error, stdout) => resolve(stdout),
    );
    child.stdin?.end();
  });
  const shellPath = out
    .split(MARK)[1]
    ?.split('\n')
    .find((line) => line.startsWith('PATH='))
    ?.slice('PATH='.length);
  if (!shellPath) return;
  const dirs = [shellPath, env.PATH ?? ''].flatMap((p) => p.split(path.delimiter)).filter(Boolean);
  env.PATH = [...new Set(dirs)].join(path.delimiter);
}
