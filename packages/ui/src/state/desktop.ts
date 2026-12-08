/** Bridge exposed by the Electron preload (apps/desktop/src/preload.cts). Absent in a browser or on the phone. */
export interface DesktopBridge {
  platform: 'darwin' | 'win32' | 'linux' | string;
  pickFolder(): Promise<string | null>;
  quit(): void;
}

export const desktop: DesktopBridge | undefined = (window as unknown as { desktopBridge?: DesktopBridge })
  .desktopBridge;
