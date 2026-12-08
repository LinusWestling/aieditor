// Sandboxed preload (must be CommonJS). Exposes the smallest possible bridge; no Node APIs leak.
const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  platform: process.platform,
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('desktop:pickFolder'),
  quit: (): void => ipcRenderer.send('desktop:quit'),
});
