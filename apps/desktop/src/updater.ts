import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { envVar, type UpdateEvent } from '@aieditor/shared';
import { app, autoUpdater as squirrel } from 'electron';
import { createInstaller, squirrelStage } from './install.ts';

interface UpdateSupport {
  enabled: boolean;
  reason?: string;
  /** Runtime feed override (`<PREFIX>_UPDATE_URL`); otherwise the feed baked into app-update.yml at build time. */
  feedUrl?: string;
}

/**
 * Updates run only in a packaged build that has a feed. No feed (env unset at build and at runtime)
 * = no network call at all. The Windows Store build never self-updates (the Store does, D19), and
 * Linux only for AppImage (the one format electron-updater supports there).
 */
function updateSupport(): UpdateSupport {
  if (!app.isPackaged) return { enabled: false, reason: 'development build' };
  if (process.windowsStore) return { enabled: false, reason: 'Microsoft Store build (the Store updates it)' };
  if (process.platform === 'linux' && !process.env.APPIMAGE)
    return { enabled: false, reason: 'not an AppImage' };
  const feedUrl = process.env[envVar('UPDATE_URL')]?.trim() || undefined;
  if (!feedUrl && !existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    return { enabled: false, reason: 'no update feed configured' };
  }
  return { enabled: true, feedUrl };
}

/** The releases page baked into the packaged package.json (`homepage`) when the build has a GitHub feed. */
function releasesUrl(): string | undefined {
  try {
    const pkg = JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf8')) as {
      homepage?: unknown;
    };
    return typeof pkg.homepage === 'string' && /^https:\/\//.test(pkg.homepage) ? pkg.homepage : undefined;
  } catch {
    return undefined;
  }
}

/** The feed answered "no / not for you" (a private repo asked without a token): retrying won't change that. */
const isAccessError = (err: unknown) => {
  const e = err as { statusCode?: number; message?: string };
  return [401, 403, 404].includes(e?.statusCode ?? 0) || /\b(401|403|404)\b/.test(String(e?.message ?? ''));
};

const SIX_HOURS = 6 * 60 * 60 * 1000;

function notesOf(raw: unknown): string[] {
  const strip = (s: string) => s.replace(/<[^>]+>/g, ' ');
  const parts = Array.isArray(raw)
    ? raw.map((n) => String((n as { note?: unknown })?.note ?? ''))
    : typeof raw === 'string'
      ? [raw]
      : [];
  return parts
    .flatMap((p) => strip(p).split(/\r?\n/))
    .map((l) => l.trim())
    .filter(Boolean);
}

type AppUpdater = import('electron-updater').AppUpdater;

export type Updater = ReturnType<typeof createUpdater>;

/** Wires electron-updater to the UI. `emit` is called for every state change. */
export function createUpdater(emit: (e: UpdateEvent) => void, beforeInstall: () => Promise<void>) {
  const support = updateSupport();
  let last: UpdateEvent = { state: 'none' };
  let updater: AppUpdater | null = null;
  let timer: NodeJS.Timeout | null = null;

  const set = (e: UpdateEvent) => {
    last = e;
    emit(e);
  };

  let stage: (() => Promise<void>) | null = null;
  const installer = createInstaller({
    prepare: async () => stage?.(),
    shutdown: beforeInstall,
    quitAndInstall: () => updater?.quitAndInstall(),
    failed: (installError) => set({ ...last, installing: false, installError }),
    recover: () => {
      app.relaunch();
      app.exit(0);
    },
  });

  async function load(): Promise<AppUpdater | null> {
    if (!support.enabled) return null;
    if (updater) return updater;
    const mod = (await import('electron-updater')) as unknown as {
      autoUpdater?: AppUpdater;
      default?: { autoUpdater: AppUpdater };
    };
    const u = mod.autoUpdater ?? mod.default?.autoUpdater;
    if (!u) return null;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = false; // installing is always an explicit "Restart to update"
    u.allowPrerelease = false;
    u.logger = null;
    if (support.feedUrl) u.setFeedURL({ provider: 'generic', url: support.feedUrl });
    u.on('checking-for-update', () => set({ state: 'checking' }));
    u.on('update-available', (i) =>
      set({ state: 'available', version: i.version, notes: notesOf(i.releaseNotes) }),
    );
    u.on('update-not-available', () => set({ state: 'none' }));
    u.on('update-downloaded', (i) =>
      set({ state: 'downloaded', version: i.version, notes: notesOf(i.releaseNotes) }),
    );
    if (process.platform === 'darwin') stage = squirrelStage(squirrel);
    u.on('error', (err) => {
      if (installer.error()) return; // the downloaded update stays offered
      set({ state: 'error', error: String(err?.message ?? err), releasesUrl: releasesUrl() });
      if (isAccessError(err) && timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    updater = u;
    return u;
  }

  async function check(): Promise<void> {
    if (last.state === 'downloaded') return emit(last);
    try {
      const u = await load();
      if (!u) return set({ state: 'none' });
      await u.checkForUpdates();
    } catch (e) {
      set({ state: 'error', error: (e as Error).message, releasesUrl: releasesUrl() });
    }
  }

  return {
    support,
    state: () => last,
    check,
    /** Quiet check shortly after launch, then every six hours. */
    start(): void {
      if (!support.enabled || timer) return;
      setTimeout(() => void check(), 10_000).unref();
      timer = setInterval(() => void check(), SIX_HOURS);
      timer.unref();
    },
    async restart(): Promise<void> {
      if (last.state !== 'downloaded' || !updater || last.installing) return;
      set({ ...last, installing: true, installError: undefined });
      await installer.install();
    },
  };
}
