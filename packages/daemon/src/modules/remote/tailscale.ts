import type { RemoteProviderInfo } from '@aieditor/shared';
import type { ChildHandle, ProcessRunner } from './proc.ts';
import { firstUrl, ProviderError, type RemoteProvider, type Started, type StartOptions } from './provider.ts';

/** research/phone-push-tailscale.md: the macOS CLI lives inside the app bundle. */
const EXTRA_PATHS: Record<string, string[]> = {
  darwin: [
    '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
    '/opt/homebrew/bin/tailscale',
    '/usr/local/bin/tailscale',
  ],
  win32: ['C:\\Program Files\\Tailscale\\tailscale.exe'],
  linux: ['/usr/bin/tailscale', '/usr/local/bin/tailscale'],
};

export const APP_HTTPS_PORT = 443;
/** Second serve port = second origin for the dev-server preview (D11, §4.6). */
export const PREVIEW_HTTPS_PORT = 8443;

export const CT_WARNING =
  'HTTPS certificates publish this machine and tailnet name in public Certificate Transparency logs.';

interface TsStatus {
  BackendState?: string;
  Version?: string;
  Self?: { DNSName?: string; Online?: boolean };
  CertDomains?: string[] | null;
}

/**
 * Tailscale: `tailscale serve` in the FOREGROUND as a child of the daemon (never `--bg`, never
 * Funnel), so quitting the app ends it (D14). Two ports: 443 → app, 8443 → preview proxy.
 */
export class TailscaleProvider implements RemoteProvider {
  readonly id = 'tailscale' as const;
  readonly warning = CT_WARNING;
  #run: ProcessRunner;
  #platform: string;
  #bin: string | null = null;
  #app: ChildHandle | null = null;
  #preview: ChildHandle | null = null;
  #hostname: string | null = null;
  #stopping = false;
  #onFailure: (e: string) => void = () => {};
  readyTimeoutMs = 15_000;

  constructor(run: ProcessRunner, platform: string = process.platform) {
    this.#run = run;
    this.#platform = platform;
  }

  async #binary(): Promise<string | null> {
    this.#bin ??= await this.#run.which('tailscale', EXTRA_PATHS[this.#platform] ?? []);
    return this.#bin;
  }

  async detect(): Promise<RemoteProviderInfo> {
    const command = await this.#binary();
    if (!command)
      return { id: 'tailscale', installed: false, ready: false, problem: 'Tailscale is not installed' };
    const r = await this.#run.exec(command, ['status', '--json'], { timeoutMs: 8000 });
    let st: TsStatus = {};
    try {
      st = JSON.parse(r.stdout) as TsStatus;
    } catch {
      return {
        id: 'tailscale',
        installed: true,
        command,
        ready: false,
        problem: plain(r.stderr) || 'Tailscale is not running',
      };
    }
    const hostname = st.Self?.DNSName?.replace(/\.$/, '') || undefined;
    const running = st.BackendState === 'Running';
    const httpsReady = !!st.CertDomains?.length;
    let problem: string | undefined;
    if (st.BackendState === 'NeedsLogin') problem = 'Sign in to Tailscale on this computer';
    else if (!running) problem = `Tailscale is ${(st.BackendState ?? 'stopped').toLowerCase()}`;
    else if (!httpsReady) problem = 'Turn on MagicDNS and HTTPS certificates in the Tailscale admin console';
    return {
      id: 'tailscale',
      installed: true,
      command,
      ...(st.Version ? { version: st.Version.split('-')[0] } : {}),
      ready: running,
      ...(hostname ? { hostname } : {}),
      httpsReady,
      ...(problem ? { problem } : {}),
    };
  }

  async start(opts: StartOptions): Promise<Started> {
    this.#stopping = false;
    this.#onFailure = opts.onFailure;
    opts.onStep('detect');
    const info = await this.detect();
    if (!info.installed || !info.command)
      throw new ProviderError('Tailscale is not installed on this computer');
    if (!info.ready || !info.hostname) throw new ProviderError(info.problem ?? 'Tailscale is not running');
    this.#hostname = info.hostname;
    opts.onStep('serve');
    this.#app = await this.#serve(info.command, APP_HTTPS_PORT, opts.appPort, opts.onStep);
    const appUrl = `https://${info.hostname}`;
    let previewUrl: string | null = null;
    if (opts.previewPort) previewUrl = await this.setPreviewPort(opts.previewPort);
    return { appUrl, previewUrl };
  }

  async setPreviewPort(port: number | null): Promise<string | null> {
    const prev = this.#preview;
    this.#preview = null;
    await prev?.stop();
    const bin = await this.#binary();
    if (!port || !bin || !this.#hostname || !this.#app) return null;
    this.#preview = await this.#serve(bin, PREVIEW_HTTPS_PORT, port, () => {});
    return `https://${this.#hostname}:${PREVIEW_HTTPS_PORT}`;
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    const kids = [this.#app, this.#preview];
    this.#app = null;
    this.#preview = null;
    await Promise.all(kids.map((k) => k?.stop()));
  }

  /** `tailscale serve --https=<port> http://127.0.0.1:<target>`: foreground, ends with the process. */
  #serve(
    bin: string,
    httpsPort: number,
    target: number,
    onStep: StartOptions['onStep'],
  ): Promise<ChildHandle> {
    const child = this.#run.spawn(bin, ['serve', `--https=${httpsPort}`, `http://127.0.0.1:${target}`]);
    const tail: string[] = [];
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err?: ProviderError) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          void child.stop();
          reject(err);
        } else resolve(child);
      };
      // No "ready" line within the timeout but still alive: serve is up (output differs by version).
      const timer = setTimeout(() => done(), this.readyTimeoutMs);
      child.onLine((line) => {
        tail.push(line);
        if (tail.length > 20) tail.shift();
        const consent = firstUrl(line, /(^|\.)tailscale\.com$/);
        if (consent) onStep('serve', consent); // "Serve is not enabled on your tailnet. To enable, visit: …"
        if (/available (within|on) your tailnet|proxy http/i.test(line)) done();
        if (/operator|access denied|permission denied/i.test(line))
          done(
            new ProviderError('Tailscale needs permission: run `sudo tailscale set --operator=$USER` once'),
          );
      });
      child.onExit((code) => {
        if (!settled)
          return done(new ProviderError(plain(tail.join('\n')) || `tailscale serve exited (${code})`));
        if (!this.#stopping && (child === this.#app || child === this.#preview))
          this.#onFailure(plain(tail.slice(-3).join(' ')) || 'tailscale serve stopped');
      });
    });
  }
}

const plain = (s: string) =>
  s
    .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' ')
    .slice(0, 300);
