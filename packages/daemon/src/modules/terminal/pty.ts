import { accessSync, chmodSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { APP_ENV_PREFIX } from '@aieditor/shared';

/**
 * Thin wrapper around node-pty, shared by the terminal drawer and Claude native mode.
 * node-pty 1.1 ships N-API prebuilds (macOS, Windows), so the same binary loads in plain Node
 * (tests, `npm run serve`) and in Electron's utility process. Linux builds it from source.
 * It is loaded lazily so the daemon still starts when the native module is missing.
 */
export interface Pty {
  readonly pid: number;
  onData(fn: (data: string) => void): void;
  onExit(fn: (e: { exitCode: number | null; signal?: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
}

export interface PtySpawnOptions {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  cols: number;
  rows: number;
}

type NodePty = typeof import('node-pty');
let loaded: NodePty | null = null;

function nodePty(): NodePty {
  if (loaded) return loaded;
  const require = createRequire(import.meta.url);
  const mod = require('node-pty') as NodePty;
  fixSpawnHelper(require);
  loaded = mod;
  return mod;
}

/**
 * npm drops the execute bit on node-pty's prebuilt `spawn-helper` (macOS), and every spawn then
 * fails with "posix_spawnp failed". Restore it once. Packaged builds must keep node-pty unpacked
 * from the asar (W7).
 */
function fixSpawnHelper(require: NodeJS.Require): void {
  if (process.platform !== 'darwin') return;
  try {
    const root = path.dirname(require.resolve('node-pty/package.json'));
    const helper = path.join(root, 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper');
    try {
      accessSync(helper, constants.X_OK);
    } catch {
      chmodSync(helper, 0o755);
    }
  } catch {
    // Built from source (build/Release) or not present: node-pty reports its own error on spawn.
  }
}

export function spawnPty(o: PtySpawnOptions): Pty {
  const p = nodePty().spawn(o.command, o.args, {
    name: 'xterm-256color',
    cols: o.cols,
    rows: o.rows,
    cwd: o.cwd,
    env: o.env,
    encoding: 'utf8',
  });
  return {
    pid: p.pid,
    onData: (fn) => void p.onData(fn),
    onExit: (fn) => void p.onExit((e) => fn({ exitCode: e.exitCode ?? null, signal: e.signal })),
    write: (d) => p.write(d),
    resize: (c, r) => p.resize(c, r),
    kill: (sig) => {
      try {
        // Windows has no signals; node-pty throws if one is given there.
        if (process.platform === 'win32') p.kill();
        else p.kill(sig ?? 'SIGHUP');
      } catch {
        /* already gone */
      }
    },
  };
}

/**
 * Environment for any PTY child: the user's environment without the daemon's own secrets
 * (`<APP_ENV_PREFIX>_*`: desktop token, data dir …) and without `CLAUDE*` variables. A parent Claude Code
 * session leaks dozens of them (session ids, a messaging token, the account e-mail), and a `claude`
 * that inherits them thinks it is a child session and skips its transcript (research §2).
 * Only user configuration that changes where Claude finds its login is kept.
 */
export function ptyEnv(base: NodeJS.ProcessEnv | Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (k.startsWith(`${APP_ENV_PREFIX}_`)) continue;
    if (/^CLAUDE/.test(k) && !KEEP_CLAUDE_VARS.has(k)) continue;
    out[k] = v;
  }
  out.TERM = 'xterm-256color';
  out.COLORTERM = 'truecolor';
  return out;
}

/** User-set Claude configuration that must survive (config dir, cloud provider choice). */
export const KEEP_CLAUDE_VARS = new Set([
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
]);

/** The user's login shell for the drawer. */
export function defaultShell(env: NodeJS.ProcessEnv = process.env): { command: string; args: string[] } {
  if (process.platform === 'win32') return { command: env.COMSPEC || 'powershell.exe', args: [] };
  return { command: env.SHELL || '/bin/zsh', args: ['-l'] };
}
