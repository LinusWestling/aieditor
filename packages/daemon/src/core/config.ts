import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envVar } from '@aieditor/shared';
import { versionFromGit } from '@aieditor/shared/version';

export interface DaemonConfig {
  /** Always loopback. Remote access goes through tailscale serve / cloudflared (D17), never a public bind. */
  host: '127.0.0.1';
  /** 0 = pick a free port. */
  port: number;
  /** Per-launch desktop token. Held only in memory by the shell and the daemon. */
  desktopToken: string;
  dataDir: string;
  /** Built UI to serve, or null (dev: Vite serves the UI). */
  uiDir: string | null;
  dev: boolean;
  /** Extra origins allowed to open the WebSocket (dev: the Vite origin; later: remote app origin). */
  allowedOrigins: string[];
  version: string;
  quiet: boolean;
}

const here = path.dirname(fileURLToPath(import.meta.url));

/** Running from the packaged app (inside app.asar), or forced by `<PREFIX>_PACKAGED=1`. Dev/QA fakes refuse to run then. */
export function isPackaged(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env[envVar('PACKAGED')] === '1') return true;
  return /[\\/]app\.asar[\\/]/.test(here);
}

export function configFromEnv(argv: string[], env: NodeJS.ProcessEnv = process.env): DaemonConfig {
  const dev = argv.includes('--dev') || env[envVar('DEV')] === '1';
  const portArg = argv.find((a) => a.startsWith('--port='))?.slice('--port='.length);
  const port = Number(portArg ?? env[envVar('PORT')] ?? (dev ? 4870 : 0));
  const appRoot = path.resolve(here, '../../../..');
  return {
    host: '127.0.0.1',
    port: Number.isFinite(port) ? port : 0,
    desktopToken: env[envVar('DESKTOP_TOKEN')] || randomBytes(32).toString('base64url'),
    dataDir: env[envVar('DATA_DIR')] || path.join(appRoot, '.dev-data'),
    uiDir: env[envVar('UI_DIR')] ?? path.join(appRoot, 'packages/ui/dist'),
    dev,
    allowedOrigins: (env[envVar('ALLOWED_ORIGINS')] ?? '').split(',').filter(Boolean),
    version: env[envVar('VERSION')] ?? versionFromGit(appRoot) ?? '0.0.0',
    quiet: env[envVar('QUIET')] === '1',
  };
}
