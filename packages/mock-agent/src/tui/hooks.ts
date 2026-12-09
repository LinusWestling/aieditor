/**
 * `--settings` handling for the fake Claude TUI: hooks (http + command, async, asyncRewake), the
 * status line command and `permissions.allow`. Payloads follow research/claude-native-mode.md §1.
 * The settings file is only read; nothing is ever written to the user's config.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

export interface HookSpec {
  type: 'http' | 'command' | string;
  url?: string;
  headers?: Record<string, string>;
  allowedEnvVars?: string[];
  command?: string;
  timeout?: number;
  async?: boolean;
  asyncRewake?: boolean;
}

export interface Settings {
  hooks?: Record<string, { matcher?: string; hooks: HookSpec[] }[]>;
  statusLine?: { type?: string; command?: string };
  permissions?: { allow?: string[]; deny?: string[] };
}

/** `--settings` takes a path or inline JSON, like the real CLI. */
export function loadJsonArg<T>(arg: string | undefined): T | null {
  if (!arg) return null;
  const text = arg.trim().startsWith('{') ? arg : existsSync(arg) ? readFileSync(arg, 'utf8') : null;
  if (text === null) throw new Error(`file not found: ${arg}`);
  return JSON.parse(text) as T;
}

/** What one hook answered: parsed JSON for http / exit-0 command, or a blocking exit 2. */
export interface HookResult {
  spec: HookSpec;
  output: Record<string, unknown> | null;
  /** command hook exited 2: stderr is fed back (blocks the action for blocking events). */
  blocked?: string;
}

const matches = (matcher: string | undefined, target: string | undefined) => {
  if (!matcher || matcher === '*' || target === undefined) return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(target);
  } catch {
    return matcher === target;
  }
};

function interpolate(value: string, allowed: string[] | undefined, env: NodeJS.ProcessEnv): string {
  // Only variables listed in allowedEnvVars are resolved; anything else stays as written.
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (m, a?: string, b?: string) => {
      const name = (a ?? b) as string;
      return allowed?.includes(name) ? (env[name] ?? '') : m;
    },
  );
}

export interface HookRunnerOptions {
  settings: Settings | null;
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** asyncRewake hook exited 2: wake the session with this text. */
  onRewake(text: string, event: string): void;
  /** Called for every hook run (tests, debugging). */
  onFire?(event: string, payload: Record<string, unknown>): void;
}

export class HookRunner {
  #o: HookRunnerOptions;
  /** Hooks are held back until the workspace is trusted (docs). */
  trusted = false;

  constructor(o: HookRunnerOptions) {
    this.#o = o;
  }

  has(event: string): boolean {
    return (this.#o.settings?.hooks?.[event]?.length ?? 0) > 0;
  }

  /**
   * Fire `event` with `payload`. Resolves when every synchronous hook answered (async ones run on).
   * `target` is what matchers match (tool name, SessionStart source, notification type).
   */
  async fire(
    event: string,
    payload: Record<string, unknown>,
    opts: { target?: string; signal?: AbortSignal } = {},
  ): Promise<HookResult[]> {
    if (!this.trusted) return [];
    this.#o.onFire?.(event, payload);
    const groups = this.#o.settings?.hooks?.[event] ?? [];
    const body = { ...payload, hook_event_name: event };
    const runs: Promise<HookResult | null>[] = [];
    for (const g of groups) {
      if (!matches(g.matcher, opts.target)) continue;
      for (const h of g.hooks ?? []) {
        // SessionStart only runs command (and mcp_tool) hooks.
        if (event === 'SessionStart' && h.type !== 'command') continue;
        if (h.type === 'http') runs.push(this.#http(h, body, opts.signal));
        else if (h.type === 'command') {
          const p = this.#command(h, body, event, opts.signal);
          if (h.async || h.asyncRewake) void p;
          else runs.push(p);
        }
      }
    }
    return (await Promise.all(runs)).filter((r): r is HookResult => r !== null);
  }

  async #http(h: HookSpec, body: unknown, signal?: AbortSignal): Promise<HookResult | null> {
    if (!h.url) return null;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    for (const [k, v] of Object.entries(h.headers ?? {}))
      headers[k] = interpolate(v, h.allowedEnvVars, this.#o.env);
    const timeout = AbortSignal.timeout((h.timeout ?? 600) * 1000);
    try {
      const res = await fetch(h.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      // Non-2xx, timeouts and connection failures are non-blocking: carry on as if no hook.
      if (!res.ok) return null;
      const text = await res.text();
      return { spec: h, output: text.trim() ? (JSON.parse(text) as Record<string, unknown>) : null };
    } catch {
      return null;
    }
  }

  #command(h: HookSpec, body: unknown, event: string, signal?: AbortSignal): Promise<HookResult | null> {
    if (!h.command) return Promise.resolve(null);
    return new Promise((resolve) => {
      const child = spawn(h.command as string, {
        shell: true,
        cwd: this.#o.cwd,
        env: this.#o.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      child.stdout.setEncoding('utf8').on('data', (d: string) => {
        out += d;
      });
      child.stderr.setEncoding('utf8').on('data', (d: string) => {
        err += d;
      });
      const timer =
        h.async || h.asyncRewake ? null : setTimeout(() => child.kill(), (h.timeout ?? 600) * 1000);
      const onAbort = () => child.kill('SIGTERM');
      signal?.addEventListener('abort', onAbort, { once: true });
      child.on('error', () => resolve(null));
      child.on('close', (code) => {
        if (timer) clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        if (code === 2) {
          if (h.asyncRewake) this.#o.onRewake(err.trim(), event);
          resolve({ spec: h, output: null, blocked: err.trim() });
          return;
        }
        let output: Record<string, unknown> | null = null;
        try {
          output = out.trim().startsWith('{') ? (JSON.parse(out) as Record<string, unknown>) : null;
        } catch {
          output = null;
        }
        resolve(code === 0 ? { spec: h, output } : null);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(body));
    });
  }
}

/** `permissions.allow` entries: `Tool`, `Tool(exact)`, `Tool(prefix:*)`. */
export function allowedBySettings(settings: Settings | null, tool: string, arg?: string): boolean {
  for (const rule of settings?.permissions?.allow ?? []) {
    const m = rule.match(/^([^(]+)(?:\((.*)\))?$/);
    if (!m || m[1] !== tool) continue;
    const spec = m[2];
    if (spec === undefined || spec === '*') return true;
    if (arg === undefined) continue;
    if (spec.endsWith(':*') ? arg.startsWith(spec.slice(0, -2)) : arg === spec) return true;
  }
  return false;
}

/** Runs `statusLine.command` with the status JSON on stdin; keeps the first line it prints. */
export async function runStatusLine(
  settings: Settings | null,
  json: unknown,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  const cmd = settings?.statusLine?.command;
  if (!cmd) return null;
  return new Promise((resolve) => {
    const child = spawn(cmd, { shell: true, cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      out += d;
    });
    const timer = setTimeout(() => child.kill(), 5000);
    child.on('error', () => resolve(null));
    child.on('close', () => {
      clearTimeout(timer);
      resolve(out.split('\n')[0] ?? '');
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(json));
  });
}
