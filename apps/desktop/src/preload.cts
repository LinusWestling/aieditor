// Sandboxed preload (must be CommonJS). Exposes the smallest possible bridge; no Node APIs leak.
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

type Off = () => void;
interface UpdateEvent {
  state: 'none' | 'checking' | 'available' | 'downloaded' | 'error';
  version?: string;
  notes?: string[];
  error?: string;
  /** Set on an error: the page to download the latest build from by hand. */
  releasesUrl?: string;
}
/** `quit`: the user asked to quit (Quit item, window close): show the confirm modal, then call `quit()`. */
interface MenuEvent {
  action: 'settings' | 'quit';
}

contextBridge.exposeInMainWorld('desktopBridge', {
  platform: process.platform,
  appVersion: ipcRenderer.sendSync('desktop:appVersion') as string,
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('desktop:pickFolder'),
  /** The real quit. Call it only after the UI's own confirm; main asks the UI first via `onMenu({action:'quit'})`. */
  quit: (): void => ipcRenderer.send('desktop:quit'),
  openPath: (p: string): Promise<void> => ipcRenderer.invoke('desktop:openPath', p),
  revealPath: (p: string): Promise<void> => ipcRenderer.invoke('desktop:revealPath', p),
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('desktop:checkForUpdates'),
  restartForUpdate: (): void => ipcRenderer.send('desktop:restartForUpdate'),
  /** Replays the current state once, then every change. Returns the unsubscribe function. */
  onUpdate: (cb: (e: UpdateEvent) => void): Off => {
    const h = (_: unknown, e: UpdateEvent) => cb(e);
    ipcRenderer.on('desktop:update', h);
    void ipcRenderer.invoke('desktop:updateState').then((s: UpdateEvent) => {
      if (s.state !== 'none') cb(s);
    });
    return () => void ipcRenderer.removeListener('desktop:update', h);
  },
  /**
   * Menu actions. Main only asks the UI about quitting while at least one listener is subscribed
   * (otherwise it quits at once), so a subscriber must handle `{action:'quit'}`.
   */
  onMenu: (cb: (e: MenuEvent) => void): Off => {
    const h = (_: unknown, e: MenuEvent) => cb(e);
    ipcRenderer.on('desktop:menu', h);
    ipcRenderer.send('desktop:menu-subscribe', 1);
    return () => {
      ipcRenderer.removeListener('desktop:menu', h);
      ipcRenderer.send('desktop:menu-subscribe', -1);
    };
  },
});
