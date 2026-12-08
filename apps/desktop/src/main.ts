import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ID, APP_NAME, envVar } from '@aieditor/shared';
import { app, BrowserWindow, dialog, ipcMain, shell, utilityProcess } from 'electron';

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

function startDaemon(): Promise<number> {
  const entry = require.resolve('@aieditor/daemon');
  const uiDir = app.isPackaged
    ? path.join(process.resourcesPath, 'ui')
    : path.resolve(here, '../../../packages/ui/dist');
  daemon = utilityProcess.fork(entry, [], {
    serviceName: `${APP_NAME}-daemon`,
    stdio: 'inherit',
    env: {
      ...process.env,
      [envVar('DESKTOP_TOKEN')]: token,
      [envVar('DATA_DIR')]: app.getPath('userData'),
      [envVar('UI_DIR')]: uiDir,
      [envVar('VERSION')]: app.getVersion(),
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
  win.on('closed', () => {
    win = null;
  });
}

ipcMain.handle('desktop:pickFolder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Open repository' });
  return r.canceled ? null : (r.filePaths[0] ?? null);
});
ipcMain.on('desktop:quit', () => app.quit());

app.whenReady().then(async () => {
  try {
    port = await startDaemon();
  } catch (e) {
    dialog.showErrorBox(APP_NAME, `Could not start: ${(e as Error).message}`);
    app.exit(1);
    return;
  }
  createWindow();
  app.on('activate', () => {
    if (!win) createWindow();
  });
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', () => {
  quitting = true;
  daemon?.postMessage({ type: 'shutdown' });
  daemon?.kill();
});
