import type { ChildHandle, ExecResult, ProcessRunner } from './proc.ts';

/**
 * Scripted stand-in for the tailscale / cloudflared CLIs. Used by the unit tests and, in dev/QA
 * only, by `<PREFIX>_MOCK_REMOTE=tailscale|cloudflare|none` so the "on" states can be clicked on a
 * machine without either CLI (like the mock agents, ARCHITECTURE §7). Never used in a packaged build.
 */
export interface FakeChild extends ChildHandle {
  cmd: string;
  args: string[];
  alive: boolean;
  emit(line: string): void;
  exit(code: number | null): void;
}

export interface FakeScript {
  /** Executables that "exist", by name → path. */
  bins: Record<string, string>;
  files?: Set<string>;
  exec?: (cmd: string, args: string[]) => ExecResult | undefined;
  /** Local ports that accept connections (`listening`). */
  listening?: Set<number>;
  /** Called when the provider kills a process it did not start. */
  onKill?: (pid: number) => boolean;
  /** Lines a spawned child prints right away (e.g. "Available within your tailnet"). */
  onSpawn?: (child: FakeChild) => void;
}

export class FakeRunner implements ProcessRunner {
  readonly calls: Array<{ cmd: string; args: string[] }> = [];
  readonly children: FakeChild[] = [];
  script: FakeScript;

  constructor(script: FakeScript) {
    this.script = script;
  }

  async exec(cmd: string, args: string[]): Promise<ExecResult> {
    this.calls.push({ cmd, args });
    return this.script.exec?.(cmd, args) ?? { code: 1, stdout: '', stderr: 'not scripted' };
  }

  spawn(cmd: string, args: string[]): ChildHandle {
    this.calls.push({ cmd, args });
    const lines: Array<(l: string) => void> = [];
    const exits: Array<(c: number | null) => void> = [];
    let code: number | null | undefined;
    const child: FakeChild = {
      cmd,
      args,
      alive: true,
      pid: 10_000 + this.children.length,
      onLine: (cb) => void lines.push(cb),
      onExit: (cb) => {
        if (code !== undefined) cb(code);
        else exits.push(cb);
      },
      emit: (l) => {
        for (const cb of lines) cb(l);
      },
      exit: (c) => {
        if (!child.alive) return;
        child.alive = false;
        code = c;
        for (const cb of exits) cb(c);
      },
      stop: async () => child.exit(null),
    };
    this.children.push(child);
    queueMicrotask(() => this.script.onSpawn?.(child));
    return child;
  }

  async which(name: string): Promise<string | null> {
    return this.script.bins[name] ?? null;
  }

  async fileExists(file: string): Promise<boolean> {
    return this.script.files?.has(file) ?? false;
  }

  readonly killed: number[] = [];

  async listening(port: number): Promise<boolean> {
    return this.script.listening?.has(port) ?? false;
  }

  kill(pid: number): boolean {
    this.killed.push(pid);
    return this.script.onKill?.(pid) ?? false;
  }

  alive(): FakeChild[] {
    return this.children.filter((c) => c.alive);
  }
}

export const FAKE_TS_HOST = 'studio-mac.tail1234.ts.net';

/** A machine with Tailscale running and HTTPS certificates on. */
export function tailscaleScript(): FakeScript {
  return {
    bins: { tailscale: '/fake/tailscale' },
    exec: (_c, args) =>
      args[0] === 'status'
        ? {
            code: 0,
            stdout: JSON.stringify({
              BackendState: 'Running',
              Version: '1.92.1-t',
              Self: { DNSName: `${FAKE_TS_HOST}.`, Online: true },
              CertDomains: [FAKE_TS_HOST],
            }),
            stderr: '',
          }
        : undefined,
    onSpawn: (child) => {
      if (child.args[0] === 'serve') {
        const port = /--https=(\d+)/.exec(child.args.join(' '))?.[1];
        child.emit('Available within your tailnet:');
        child.emit(`https://${FAKE_TS_HOST}${port === '443' ? '' : `:${port}`}/`);
        child.emit(`|-- proxy ${child.args.at(-1)}`);
      }
    },
  };
}

export const FAKE_TUNNEL_ID = '6ff42ae2-765d-4adf-8112-31c55c1551ef';

/** A machine with cloudflared signed in (cert.pem present). */
export function cloudflareScript(home: string): FakeScript {
  return {
    bins: { cloudflared: '/fake/cloudflared' },
    files: new Set([`${home}/.cloudflared/cert.pem`]),
    exec: (_c, args) => {
      const a = args.join(' ');
      if (a === '--version')
        return { code: 0, stdout: 'cloudflared version 2026.11.0 (built 2026-11-20)', stderr: '' };
      if (a.startsWith('tunnel list')) return { code: 0, stdout: '[]', stderr: '' };
      if (a.startsWith('tunnel create'))
        return { code: 0, stdout: JSON.stringify({ id: FAKE_TUNNEL_ID, name: args.at(-1) }), stderr: '' };
      if (a.startsWith('tunnel route dns')) return { code: 0, stdout: 'Added CNAME', stderr: '' };
      return undefined;
    },
    onSpawn: (child) => {
      if (child.args.includes('run'))
        child.emit('INF Registered tunnel connection connIndex=0 location=ams01');
    },
  };
}
