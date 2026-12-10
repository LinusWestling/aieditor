import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME } from '@aieditor/shared';
import { BrowserWindow, Menu, shell } from 'electron';

/**
 * The app window: creation, navigation policy, context menu, and whether the renderer can answer a
 * question right now (loaded, responsive, subscribed to menu events). This module owns `win`.
 */
const here = path.dirname(fileURLToPath(import.meta.url));

let win: BrowserWindow | null = null;
let uiReady = false;
let uiUnresponsive = false;
let menuSubscribers = 0;

export interface WindowOptions {
  /** The UI URL to load (the token rides in its fragment). */
  url: string;
  /** The daemon origin: the only place the window may navigate to. */
  origin: string;
  /** The close button was pressed. Call `preventDefault` to keep the window. */
  onClose(e: Electron.Event): void;
}

export const hasWindow = (): boolean => !!win && !win.isDestroyed();

/** The window, when it exists (dialogs attach to it). */
export const currentWindow = (): BrowserWindow | null => (hasWindow() ? win : null);

/** The renderer is loaded, responsive and listening for menu events: it can show the quit modal. */
export const uiCanAnswer = (): boolean => uiReady && !uiUnresponsive && menuSubscribers > 0;

/** `desktop:menu-subscribe`: the renderer added (+1) or removed (-1) an `onMenu` listener. */
export function menuSubscribe(delta: number): void {
  menuSubscribers = Math.max(0, menuSubscribers + (delta > 0 ? 1 : -1));
}

export function send(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
}

export function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function createWindow(opts: WindowOptions): void {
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
  win.loadURL(opts.url);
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
  win.on('close', opts.onClose);
  installNavigationPolicy(win.webContents, opts.origin);
  installContextMenu(win.webContents);
  win.on('closed', () => {
    win = null;
  });
}

/** Never navigate the app window away from the daemon origin; open links in the browser. */
function installNavigationPolicy(wc: Electron.WebContents, origin: string): void {
  wc.on('will-navigate', (e, url) => {
    if (!url.startsWith(origin)) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/** Electron has no default context menu: images (copy / save) and text fields (cut, copy, paste). */
function installContextMenu(wc: Electron.WebContents): void {
  wc.on('context-menu', (_e, params) => {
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
}
