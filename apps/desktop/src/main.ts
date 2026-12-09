import { randomBytes } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ID, APP_NAME, envVar } from '@aieditor/shared';
import { versionFromGit } from '@aieditor/shared/version';
import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, shell, utilityProcess } from 'electron';
import { installMenu } from './menu.ts';
import { createUpdater, type UpdateEvent } from './updater.ts';

/**
 * Electron shell. Owns no product logic: it starts the daemon as a utility process,
 * hands it a per-launch desktop token, and shows the daemon-served UI.
 * D14: quitting the app stops the daemon, and with it every session, dev server and tunnel.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
if (!app.requestSingleInstanceLock()) app.quit();

const token = randomBytes(32).toString('base64url');
let daemon: Electron.UtilityProcess | null = null;
let port = 0;
let win: BrowserWindow | null = null;
let quitting = false;
/** True once the user (or a safety net) confirmed: before-quit and window close then let the quit through. */
let quitConfirmed = false;
let uiReady = false;
let uiUnresponsive = false;
let menuSubscribers = 0;
let lastQuitAsk = 0;

const send = (channel: string, payload: unknown) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
};

/** Real quit: the confirm modal already ran (or a safety net skipped it). */
function quitNow(): void {
  quitConfirmed = true;
  app.quit();
}

let nativeAsking = false;

/**
 * User asked to quit (menu, window close, dock, Cmd+Q). The renderer owns the "Quit?" modal (sh-quit) and
 * calls `desktopBridge.quit()` on confirm. When the renderer cannot answer (not loaded, crashed,
 * unresponsive, nobody listening) or the user asks again within 3 s (the modal may be stuck behind a
 * busy UI), a native dialog asks instead. Quitting stops every session, so it is never silent: a
 * laggy window once turned an innocent close into a quit that took all running agents with it.
 */
function requestQuit(): void {
  if (quitConfirmed) {
    quitNow();
    return;
  }
  const hasWindow = !!win && !win.isDestroyed();
  if (!hasWindow) {
    quitNow();
    return;
  }
  const now = Date.now();
  const canAsk = uiReady && !uiUnresponsive && menuSubscribers > 0;
  const repeated = now - lastQuitAsk < 3000;
  lastQuitAsk = now;
  if (canAsk && !repeated) {
    send('desktop:menu', { action: 'quit' });
    return;
  }
  if (nativeAsking) return;
  nativeAsking = true;
  void dialog
    .showMessageBox(win as BrowserWindow, {
      type: 'warning',
      buttons: ['Cancel', 'Quit'],
      defaultId: 0,
      cancelId: 0,
      title: APP_NAME,
      message: `Quit ${APP_NAME}?`,
      detail: 'Running agent sessions, dev servers and remote access stop.',
    })
    .then((r) => {
      if (r.response === 1) quitNow();
    })
    .finally(() => {
      nativeAsking = false;
    });
}

// Daemon entry: the bundled file next to the app resources when packaged, the workspace build in dev.
// One version everywhere: an installer carries its release tag; a checkout asks git for the latest tag.
const appVersion = app.isPackaged ? app.getVersion() : (versionFromGit(here) ?? app.getVersion());

function daemonEntry(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'daemon', 'daemon.mjs')
    : require.resolve('@aieditor/daemon');
}

function startDaemon(): Promise<number> {
  const entry = daemonEntry();
  const uiDir = app.isPackaged
    ? path.join(process.resourcesPath, 'ui')
    : path.resolve(here, '../../../packages/ui/dist');
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  if (app.isPackaged) {
    // The daemon refuses mock agents when it knows it is packaged (resolveLaunch); never let env undo that.
    // The fake remote providers (W5) are dev/QA only as well: a release must never pretend Tailscale is on.
    childEnv[envVar('PACKAGED')] = '1';
    delete childEnv[envVar('MOCK_AGENTS')];
    delete childEnv[envVar('MOCK_REMOTE')];
  }
  daemon = utilityProcess.fork(entry, [], {
    serviceName: `${APP_NAME}-daemon`,
    stdio: 'inherit',
    env: {
      ...childEnv,
      [envVar('DESKTOP_TOKEN')]: token,
      [envVar('DATA_DIR')]: app.getPath('userData'),
      [envVar('UI_DIR')]: uiDir,
      [envVar('VERSION')]: appVersion,
      [envVar('PORT')]: '0',
    },
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('daemon did not start in 15 s')), 15_000);
    daemon?.on('message', (m: { type?: string; port?: number }) => {
      if (m?.type === 'ready' && m.port) {
        clearTimeout(timer);
        resolve(m.port);
      }
    });
    daemon?.on('exit', (code) => {
      clearTimeout(timer);
      daemon = null;
      if (quitting) return;
      if (!app.isReady() || port === 0) reject(new Error(`daemon exited with ${code}`));
      else
        dialog.showErrorBox(APP_NAME, `The background service stopped (code ${code}). Restart ${APP_NAME}.`);
    });
  });
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: APP_NAME,
    show: false,
    backgroundColor: '#06070a',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 19 },
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  const origin = `http://127.0.0.1:${port}`;
  // The token rides in the fragment: never sent over HTTP, removed by the UI on load.
  win.loadURL(`${process.env[envVar('UI_URL')] ?? origin}/#token=${token}`);
  win.once('ready-to-show', () => win?.show());
  uiReady = false;
  uiUnresponsive = false;
  menuSubscribers = 0;
  win.webContents.on('did-start-loading', () => {
    uiReady = false;
    menuSubscribers = 0; // the renderer resubscribes after a reload
  });
  win.webContents.on('did-finish-load', () => {
    uiReady = true;
  });
  win.webContents.on('render-process-gone', () => {
    uiReady = false;
  });
  win.on('unresponsive', () => {
    uiUnresponsive = true;
  });
  win.on('responsive', () => {
    uiUnresponsive = false;
  });
  // The close button asks the same question as Quit (closing the last window quits, D14).
  win.on('close', (e) => {
    if (quitConfirmed) return;
    e.preventDefault();
    requestQuit();
  });
  // Never navigate the app window away from the daemon origin; open links in the browser.
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Electron has no default context menu: images (copy / save) and text fields (cut, copy, paste).
  win.webContents.on('context-menu', (_e, params) => {
    const wc = win?.webContents;
    if (!wc) return;
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (params.mediaType === 'image' && params.srcURL) {
      items.push(
        { label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) },
        { label: 'Save Image As…', click: () => wc.downloadURL(params.srcURL) },
      );
    } else if (params.isEditable) {
      items.push(
        { role: 'cut', enabled: params.editFlags.canCut },
        { role: 'copy', enabled: params.editFlags.canCopy },
        { role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll' },
      );
    } else if (params.selectionText) {
      items.push({ role: 'copy' }, { type: 'separator' }, { role: 'selectAll' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
  win.on('closed', () => {
    win = null;
  });
}

ipcMain.handle('desktop:pickFolder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Open repository' });
  return r.canceled ? null : (r.filePaths[0] ?? null);
});
// Open / reveal a file the UI shows (W6 preview). Only existing regular files, never anything that would run.
const RUNNABLE =
  /\.(app|command|sh|bash|zsh|bat|cmd|exe|msi|scr|ps1|jar|scpt|workflow|appimage|desktop|lnk|vbs)$/i;
async function usableFile(p: unknown): Promise<string | null> {
  if (typeof p !== 'string' || !path.isAbsolute(p)) return null;
  try {
    return (await stat(p)).isFile() ? p : null;
  } catch {
    return null;
  }
}
ipcMain.handle('desktop:openPath', async (_e, p: unknown) => {
  const f = await usableFile(p);
  if (f && !RUNNABLE.test(f)) await shell.openPath(f);
});
ipcMain.handle('desktop:revealPath', async (_e, p: unknown) => {
  const f = await usableFile(p);
  if (f) shell.showItemInFolder(f);
});
ipcMain.on('desktop:quit', quitNow);
ipcMain.on('desktop:appVersion', (e) => {
  e.returnValue = appVersion;
});
ipcMain.on('desktop:menu-subscribe', (_e, delta: number) => {
  menuSubscribers = Math.max(0, menuSubscribers + (delta > 0 ? 1 : -1));
});

const updater = createUpdater(
  (e: UpdateEvent) => send('desktop:update', e),
  () => {
    quitConfirmed = true; // the UI already showed its prompt; the installer restart must not be intercepted
    quitting = true;
    daemon?.postMessage({ type: 'shutdown' });
  },
);
ipcMain.handle('desktop:checkForUpdates', () => updater.check());
ipcMain.handle('desktop:updateState', () => updater.state());
ipcMain.on('desktop:restartForUpdate', () => updater.restart());

const showWindow = () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
};

// SIGTERM / SIGINT and the OS shutting down are not user questions: quit for real, daemon included.
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, quitNow);
powerMonitor.on('shutdown', () => {
  quitConfirmed = true;
});

app.whenReady().then(async () => {
  installMenu({
    settings: () => {
      showWindow();
      send('desktop:menu', { action: 'settings' });
    },
    checkForUpdates: () => void updater.check(),
    quit: requestQuit,
  });
  try {
    port = await startDaemon();
  } catch (e) {
    dialog.showErrorBox(APP_NAME, `Could not start: ${(e as Error).message}`);
    app.exit(1);
    return;
  }
  createWindow();
  updater.start();
  app.on('activate', () => {
    if (!win) createWindow();
  });
});

app.on('second-instance', showWindow);

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (!quitConfirmed) {
    // Quit from the Dock menu or elsewhere: ask first (the window-close path above handles itself).
    e.preventDefault();
    requestQuit();
    return;
  }
  quitting = true;
});
app.on('will-quit', () => {
  quitting = true;
  daemon?.postMessage({ type: 'shutdown' });
  daemon?.kill();
});
