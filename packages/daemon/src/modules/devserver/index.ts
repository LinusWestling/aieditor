import { type ChildProcess, spawn } from 'node:child_process';
import net from 'node:net';
import { APP_ENV_PREFIX, type DevServerConfig, type DevServerState } from '@aieditor/shared';
import type { DaemonContext } from '../../core/context.ts';
import { fail } from '../../core/errors.ts';
import { resolveInside } from '../../core/paths.ts';
import type { Router } from '../../core/router.ts';
import { Signer } from '../../core/signing.ts';
import { type PreviewProxy, startPreviewProxy, TICKET_PARAM, TICKET_TTL_MS } from './proxy.ts';
import { readRunConfigs, writeRunConfigs } from './runconfig.ts';

const LOG_CAP = 200_000;
const READY_TIMEOUT_MS = 90_000;
const KILL_GRACE_MS = 3_000;

interface Run {
  repoId: string;
  config: DevServerConfig;
  status: DevServerState['status'];
  proc?: ChildProcess;
  exitCode?: number;
  logs: string;
  proxy?: PreviewProxy;
  target: { host: string; port: number };
  stopping: boolean;
  scope: string;
}

/** Everything of ours stays out of the dev server's environment: it runs untrusted repo code. */
export function childEnv(base: NodeJS.ProcessEnv, config: DevServerConfig): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (!k.startsWith(`${APP_ENV_PREFIX}_`)) env[k] = v;
  return { ...env, ...config.env, PORT: String(config.port), BROWSER: 'none', FORCE_COLOR: '0' };
}

const probe = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect({ host, port, timeout: 400 }, () => {
      s.destroy();
      resolve(true);
    });
    s.on('error', () => resolve(false));
    s.on('timeout', () => {
      s.destroy();
      resolve(false);
    });
  });

/**
 * Per-repo run configs (`.<APP_NAME>/run.json`, D16), dev-server processes, logs, and one isolated
 * preview proxy per running config. Nothing starts without an explicit `devserver.start`, and
 * every child is killed when the daemon stops (D14).
 */
export function registerDevServer(router: Router, ctx: DaemonContext): void {
  const signer = new Signer();
  const runs = new Map<string, Run>();
  const key = (repoId: string, configId: string) => `${repoId}\0${configId}`;
  const extraHosts = (process.env[`${APP_ENV_PREFIX}_PREVIEW_HOSTS`] ?? '').split(',').filter(Boolean);

  /** `full` carries URLs and a fresh single-use ticket; broadcast events never do. */
  const snapshot = (r: Run, full: boolean, role: 'desktop' | 'device' = 'desktop'): DevServerState => {
    const s: DevServerState = { repoId: r.repoId, configId: r.config.id, status: r.status };
    if (r.proc?.pid && r.status !== 'stopped' && r.status !== 'crashed') s.pid = r.proc.pid;
    if (r.exitCode !== undefined) s.exitCode = r.exitCode;
    if (full && r.status === 'running' && r.proxy) {
      if (role === 'desktop') s.localUrl = `http://localhost:${r.config.port}`;
      const { token } = signer.sign({ k: 'preview-ticket', s: r.scope }, TICKET_TTL_MS);
      // A phone reaches the proxy only through the remote preview origin (W5), when it exposes this one.
      const remote =
        role === 'device' && ctx.remote.previewPort === r.proxy.port ? ctx.remote.previewOrigin : null;
      s.previewUrl = `${remote ?? r.proxy.origin}/?${TICKET_PARAM}=${token}`;
    }
    return s;
  };
  const publish = (r: Run) => ctx.bus.emit('devserver.state', snapshot(r, false));
  const append = (r: Run, chunk: string) => {
    r.logs = (r.logs + chunk).slice(-LOG_CAP);
    ctx.bus.emit('devserver.log', { repoId: r.repoId, configId: r.config.id, chunk });
  };

  async function killTree(r: Run): Promise<void> {
    const p = r.proc;
    if (!p || p.exitCode !== null || p.signalCode !== null) return;
    const exited = new Promise<void>((resolve) => p.once('exit', () => resolve()));
    const send = (sig: NodeJS.Signals) => {
      try {
        if (process.platform !== 'win32' && p.pid) process.kill(-p.pid, sig);
        else p.kill(sig);
      } catch {
        /* already gone */
      }
    };
    send('SIGTERM');
    const timer = setTimeout(() => send('SIGKILL'), KILL_GRACE_MS);
    await exited;
    clearTimeout(timer);
  }

  async function findConfig(repoId: string, configId: string) {
    const repo = await ctx.repos.require(repoId);
    const config = (await readRunConfigs(repo.path)).find((c) => c.id === configId);
    if (!config) return fail('not_found', `no run configuration "${configId}"`);
    return { repo, config };
  }

  async function start(repoId: string, configId: string): Promise<Run> {
    const existing = runs.get(key(repoId, configId));
    if (existing && (existing.status === 'running' || existing.status === 'starting')) return existing;
    const { repo, config } = await findConfig(repoId, configId);
    const cwd = config.cwd ? await resolveInside(repo.path, config.cwd) : repo.path;
    const r: Run = {
      repoId,
      config,
      status: 'starting',
      logs: '',
      target: { host: '127.0.0.1', port: config.port },
      stopping: false,
      scope: `${repoId}/${configId}`,
    };
    runs.set(key(repoId, configId), r);
    append(r, `$ ${config.command}\n`);
    const proc = spawn(config.command, {
      shell: true,
      cwd,
      env: childEnv(process.env, config),
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    r.proc = proc;
    proc.stdout?.on('data', (d: Buffer) => append(r, d.toString()));
    proc.stderr?.on('data', (d: Buffer) => append(r, d.toString()));
    proc.on('error', (e) => append(r, `failed to start: ${e.message}\n`));
    proc.on('exit', (code, signal) => {
      if (r.proc !== proc) return;
      r.exitCode = code ?? undefined;
      r.status = r.stopping || code === 0 ? 'stopped' : 'crashed';
      append(r, `\nProcess exited (${signal ?? `code ${code}`})\n`);
      if (r.proxy && ctx.remote.previewPort === r.proxy.port) ctx.remote.setPreviewPort(null);
      void r.proxy?.close();
      r.proxy = undefined;
      publish(r);
    });
    publish(r);
    void waitReady(r, proc);
    return r;
  }

  async function waitReady(r: Run, proc: ChildProcess): Promise<void> {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (r.proc === proc && proc.exitCode === null && Date.now() < deadline) {
      for (const host of ['127.0.0.1', '::1']) {
        if (await probe(host, r.config.port)) {
          r.target = { host, port: r.config.port };
          r.proxy = await startPreviewProxy({
            signer,
            scope: r.scope,
            target: () => r.target,
            allowedHosts: () => {
              const o = ctx.remote.previewOrigin;
              return o ? [...extraHosts, new URL(o).host] : extraHosts;
            },
          });
          if (r.proc !== proc || proc.exitCode !== null) {
            void r.proxy.close();
            r.proxy = undefined;
            return;
          }
          r.status = 'running';
          // The most recently started dev server marked `phone` is the one exposed on the remote
          // preview origin; others stay desktop-only.
          if (r.config.phone) ctx.remote.setPreviewPort(r.proxy.port);
          publish(r);
          return;
        }
      }
      await new Promise((res) => setTimeout(res, 300));
    }
    if (r.proc === proc && proc.exitCode === null) {
      append(
        r,
        `\nNothing listened on port ${r.config.port} after ${READY_TIMEOUT_MS / 1000}s. Stopping it.\n`,
      );
      await killTree(r);
    }
  }

  async function stop(r: Run): Promise<void> {
    r.stopping = true;
    await killTree(r);
    if (r.status === 'starting' || r.status === 'running') {
      r.status = 'stopped';
      publish(r);
    }
  }

  ctx.onStop.push(async () => {
    await Promise.all([...runs.values()].map((r) => stop(r)));
    await Promise.all([...runs.values()].map((r) => r.proxy?.close()));
  });

  router.register('devserver.configs', async ({ repoId }) =>
    readRunConfigs((await ctx.repos.require(repoId)).path),
  );
  router.register('devserver.saveConfigs', async ({ repoId, configs }) =>
    writeRunConfigs((await ctx.repos.require(repoId)).path, configs),
  );
  router.register('devserver.state', async ({ repoId }, caller) => {
    const repo = await ctx.repos.require(repoId);
    const configs = await readRunConfigs(repo.path);
    return configs.map((c) => {
      const r = runs.get(key(repoId, c.id));
      return r
        ? snapshot(r, true, caller.role)
        : ({ repoId, configId: c.id, status: 'stopped' } satisfies DevServerState);
    });
  });
  router.register('devserver.start', async ({ repoId, configId }, caller) => {
    const r = await start(repoId, configId);
    return snapshot(r, true, caller.role);
  });
  router.register('devserver.stop', async ({ repoId, configId }, caller) => {
    const r = runs.get(key(repoId, configId));
    if (!r) return { repoId, configId, status: 'stopped' as const };
    await stop(r);
    return snapshot(r, true, caller.role);
  });
  router.register('devserver.logs', async ({ repoId, configId, tail }) => {
    const logs = runs.get(key(repoId, configId))?.logs ?? '';
    return tail ? logs.split('\n').slice(-tail).join('\n') : logs;
  });
}
