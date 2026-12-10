import { type ChildProcess, spawn } from 'node:child_process';
import type { Logger } from '../../../core/log.ts';
import type { LaunchSpec } from '../backend.ts';
import { JsonRpcPeer } from './jsonrpc.ts';

const STDERR_TAIL = 8 * 1024;

/** A started agent process with its JSON-RPC peer. */
export class AgentProcess {
  readonly child: ChildProcess;
  readonly peer: JsonRpcPeer;
  stderr = '';
  exitCode: number | null = null;
  exitSignal: NodeJS.Signals | null = null;
  readonly exited: Promise<void>;
  #killMs: number;

  constructor(launch: LaunchSpec, cwd: string, env: Record<string, string>, log: Logger, killMs: number) {
    this.#killMs = killMs;
    this.child = spawn(launch.command, launch.args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      // Own process group on POSIX so close() also stops whatever the CLI started (D14).
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    this.peer = new JsonRpcPeer(
      this.child.stdout as NonNullable<ChildProcess['stdout']>,
      this.child.stdin as NonNullable<ChildProcess['stdin']>,
    );
    this.peer.onProtocolError = (d) => log.warn('acp protocol', { detail: d });
    this.child.stderr?.setEncoding('utf8');
    this.child.stderr?.on('data', (c: string) => {
      this.stderr = (this.stderr + c).slice(-STDERR_TAIL);
    });
    this.exited = new Promise((resolve) => {
      this.child.once('exit', (code, signal) => {
        this.exitCode = code;
        this.exitSignal = signal;
        this.peer.close(new Error(`agent exited (${code ?? signal})`));
        resolve();
      });
      this.child.once('error', (e) => {
        this.peer.close(e);
        resolve();
      });
    });
  }

  get running(): boolean {
    return this.child.exitCode === null && this.child.signalCode === null && this.child.pid !== undefined;
  }

  async kill(): Promise<void> {
    if (!this.running) return;
    this.#signal('SIGTERM');
    const t = setTimeout(() => this.#signal('SIGKILL'), this.#killMs);
    await this.exited;
    clearTimeout(t);
  }

  #signal(sig: NodeJS.Signals) {
    try {
      if (process.platform !== 'win32' && this.child.pid) process.kill(-this.child.pid, sig);
      else this.child.kill(sig);
    } catch {
      try {
        this.child.kill(sig);
      } catch {}
    }
  }

  /** Last lines of stderr for crash cards (ag-crash). */
  tail(lines = 6): string {
    return this.stderr.trimEnd().split('\n').slice(-lines).join('\n');
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
