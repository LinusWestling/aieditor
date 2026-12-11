import { execFile, spawn } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const supervisor = path.join(path.dirname(here), `serve-supervisor${path.extname(here)}`);

/**
 * The only way the remote providers touch the system: run a CLI and wait, or keep one running
 * as a child of the daemon (D14). Tests pass a fake. Always argv arrays, never a shell.
 */
export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface ChildHandle {
  readonly pid: number | undefined;
  /** stdout + stderr lines as they come. */
  onLine(cb: (line: string) => void): void;
  onExit(cb: (code: number | null) => void): void;
  /** SIGTERM, then SIGKILL after a grace period. Resolves on exit. */
  stop(): Promise<void>;
}

export interface ProcessRunner {
  exec(cmd: string, args: string[], opts?: { timeoutMs?: number }): Promise<ExecResult>;
  spawn(cmd: string, args: string[], opts?: { stopWithParent?: boolean }): ChildHandle;
  /** First executable found on PATH or in `extra` (absolute paths). */
  which(name: string, extra?: string[]): Promise<string | null>;
  fileExists(file: string): Promise<boolean>;
  /** Whether something on this machine accepts TCP connections on 127.0.0.1:`port`. */
  listening(port: number): Promise<boolean>;
  /** SIGTERM a process this daemon did not start (a stale `tailscale serve`). False if it is gone or not ours. */
  kill(pid: number): boolean;
}

export const realRunner: ProcessRunner = {
  exec(cmd, args, opts = {}) {
    return new Promise((resolve) => {
      execFile(
        cmd,
        args,
        { timeout: opts.timeoutMs ?? 20_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          const code = err ? (typeof err.code === 'number' ? err.code : null) : 0;
          resolve({
            code,
            stdout: String(stdout),
            stderr: String(stderr || (err && !stderr ? err.message : '')),
          });
        },
      );
    });
  },

  spawn(cmd, args, { stopWithParent = false } = {}) {
    const child = stopWithParent
      ? spawn(process.execPath, [supervisor, cmd, ...args], {
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        })
      : spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const lineCbs: Array<(l: string) => void> = [];
    const exitCbs: Array<(c: number | null) => void> = [];
    let exited = false;
    let exitCode: number | null = null;
    // A child that never spawned (missing binary) emits 'error' and 'close' but no 'exit':
    // completion settles once on whichever comes first, and replays to later subscribers.
    const settle = (code: number | null) => {
      if (exited) return;
      exited = true;
      exitCode = code;
      for (const cb of exitCbs.splice(0)) cb(code);
    };
    const feed = (buf: Buffer) => {
      for (const l of buf.toString().split(/\r?\n/)) if (l.trim()) for (const cb of lineCbs) cb(l);
    };
    child.stdout?.on('data', feed);
    child.stderr?.on('data', feed);
    child.on('error', (e) => {
      for (const cb of lineCbs) cb(String(e));
      // Also emitted when a kill fails; only a spawn failure means it is over.
      if (child.pid === undefined) settle(null);
    });
    if (!stopWithParent) child.on('exit', (code) => settle(code));
    child.on('close', (code) => settle(code));
    const onExit = (cb: (c: number | null) => void) => {
      if (exited) cb(exitCode);
      else exitCbs.push(cb);
    };
    return {
      pid: child.pid,
      onLine: (cb) => void lineCbs.push(cb),
      onExit,
      stop: () =>
        new Promise<void>((resolve) => {
          if (exited) return resolve();
          if (stopWithParent) {
            onExit(() => resolve());
            child.stdin?.destroy();
            return;
          }
          // No pid: it never spawned, and signalling it would hit pid 0, our own process group.
          if (child.pid === undefined) return onExit(() => resolve());
          const kill = setTimeout(() => child.kill('SIGKILL'), 3000);
          onExit(() => {
            clearTimeout(kill);
            resolve();
          });
          child.kill('SIGTERM');
        }),
    };
  },

  async which(name, extra = []) {
    const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
    const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
    const candidates = [...dirs.flatMap((d) => exts.map((e) => path.join(d, name + e))), ...extra];
    for (const c of candidates) {
      try {
        await access(c, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
        return c;
      } catch {}
    }
    return null;
  },

  async fileExists(file) {
    try {
      await access(file, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  },

  listening(port) {
    return new Promise((resolve) => {
      const sock = connect({ host: '127.0.0.1', port });
      const done = (ok: boolean) => {
        sock.destroy();
        resolve(ok);
      };
      sock.setTimeout(1000, () => done(false));
      sock.once('connect', () => done(true));
      sock.once('error', () => done(false));
    });
  },

  kill(pid) {
    try {
      process.kill(pid, 'SIGTERM');
      return true;
    } catch {
      return false;
    }
  },
};
