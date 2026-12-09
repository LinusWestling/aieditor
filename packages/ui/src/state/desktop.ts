/** Bridge exposed by the Electron preload (apps/desktop/src/preload.cts). Absent in a browser or on the phone. */
export interface DesktopBridge {
  platform: 'darwin' | 'win32' | 'linux' | string;
  pickFolder(): Promise<string | null>;
  quit(): void;
  /** Optional (W7 wires the IPC): open a file with the OS default app / reveal it in the file manager. */
  openPath?(absPath: string): Promise<void> | void;
  revealPath?(absPath: string): Promise<void> | void;
}

export const desktop: DesktopBridge | undefined = (window as unknown as { desktopBridge?: DesktopBridge })
  .desktopBridge;
