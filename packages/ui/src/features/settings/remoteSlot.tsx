import type { ComponentType } from 'react';

/**
 * W5's remote UI, picked up when it is part of the build (it lands before this shell does).
 * Each file is matched by name so a build without it still shows an honest "not part of this build" note.
 */
const one = <T,>(mods: Record<string, T>): T | undefined => Object.values(mods)[0];

type SettingsProps = { onPair: () => void; onSetup: () => void };
type SetupProps = { onDone: () => void; onSkip?: () => void };
type PairProps = { onPaired?: (deviceName: string) => void };

export const RemoteSettings: ComponentType<SettingsProps> | undefined = one(
  import.meta.glob<{ RemoteSettings?: ComponentType<SettingsProps> }>('../remote/RemoteSettings.tsx', {
    eager: true,
  }),
)?.RemoteSettings;

export const RemoteSetup: ComponentType<SetupProps> | undefined = one(
  import.meta.glob<{ RemoteSetup?: ComponentType<SetupProps> }>('../remote/RemoteSetup.tsx', { eager: true }),
)?.RemoteSetup;

export const PairPanel: ComponentType<PairProps> | undefined = one(
  import.meta.glob<{ PairPanel?: ComponentType<PairProps> }>('../remote/PairPanel.tsx', { eager: true }),
)?.PairPanel;
