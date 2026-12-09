export interface UpdateEvent {
  state: 'none' | 'checking' | 'available' | 'downloaded' | 'error';
  version?: string;
  notes?: string[];
  error?: string;
  /** Set on an error: the page to download the latest build from by hand. */
  releasesUrl?: string;
}

/** Bridge exposed by the Electron preload (apps/desktop/src/preload.cts). Absent in a browser or on the phone. */
export interface DesktopBridge {
  platform: 'darwin' | 'win32' | 'linux' | string;
  appVersion?: string;
  pickFolder(): Promise<string | null>;
  quit(): void;
  /** Optional (W7 wires the IPC): open a file with the OS default app / reveal it in the file manager. */
  openPath?(absPath: string): Promise<void> | void;
  revealPath?(absPath: string): Promise<void> | void;
  checkForUpdates?(): void;
  restartForUpdate?(): void;
  onUpdate?(cb: (e: UpdateEvent) => void): () => void;
  /** Native menu items: `quit` (⌘Q, window close) goes through the sh-quit modal; `settings` is ⌘,. */
  onMenu?(cb: (e: { action: 'quit' | 'settings' | 'check-updates' }) => void): () => void;
}

export const desktop: DesktopBridge | undefined = (window as unknown as { desktopBridge?: DesktopBridge })
  .desktopBridge;

/** macOS (the desktop app's own platform, or a Mac browser): shortcuts show ⌘ there and Ctrl elsewhere. */
export const isMac: boolean = desktop?.platform
  ? desktop.platform === 'darwin'
  : /Mac/.test(navigator.platform);

/** A shortcut hint for the platform: `hint(',')` → "⌘," on macOS, "Ctrl ," elsewhere. */
export const hint = (key: string): string => (isMac ? `⌘${key}` : `Ctrl ${key}`);
