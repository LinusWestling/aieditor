import { useSyncExternalStore } from 'react';

/** Which full-window page or overlay the shell shows besides the three tabs. W7 owns it. */
import type { SettingsSection } from '../domains/settings/sections.ts';

export interface Overlays {
  settings: SettingsSection | null;
  pairing: boolean;
  palette: boolean;
  quit: boolean;
  update: boolean;
  /** Onboarding opened again from Settings (the first run shows it on its own). */
  onboarding: boolean;
}

let state: Overlays = {
  settings: null,
  pairing: false,
  palette: false,
  quit: false,
  update: false,
  onboarding: false,
};
const subs = new Set<() => void>();

function set(patch: Partial<Overlays>): void {
  state = { ...state, ...patch };
  for (const cb of subs) cb();
}

export const overlays = {
  openSettings: (page: SettingsSection = 'agents') => set({ settings: page, pairing: false, palette: false }),
  openPairing: () => set({ settings: 'remote', pairing: true, palette: false }),
  closePairing: () => set({ pairing: false }),
  closeSettings: () => set({ settings: null }),
  setPalette: (open: boolean) => set({ palette: open }),
  setQuit: (open: boolean) => set({ quit: open, palette: false }),
  openOnboarding: () => set({ onboarding: true, settings: null, palette: false }),
  closeOnboarding: () => set({ onboarding: false }),
  setUpdate: (open: boolean) => set({ update: open }),
};

export function useOverlays(): Overlays {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => state,
  );
}

/** Other features listen for these (document in handover): palette and menu actions that need a tab's own UI. */
export type AppCommand =
  | { id: 'session.new' }
  | { id: 'session.select'; sessionId: string }
  | { id: 'git.merge' }
  | { id: 'usage.open' }
  | { id: 'file.open'; path: string };

export const runCommand = (cmd: AppCommand): void => {
  window.dispatchEvent(new CustomEvent('app:command', { detail: cmd }));
};
