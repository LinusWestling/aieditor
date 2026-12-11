import type { ComponentType } from 'react';

/**
 * W5's remote UI, picked up when it is part of the build. Matched by file name so a build without it still
 * shows an honest "not part of this build" note. Contract (W5): `features/remote/settings.tsx` exports
 * `RemoteSettings` (no props, body only, setup and pairing open in place). First run no longer embeds remote
 * setup (D42): the Getting started checklist opens Settings → Remote instead.
 */
const one = <T,>(mods: Record<string, T>): T | undefined => Object.values(mods)[0];

export const RemoteSettings: ComponentType | undefined = one(
  import.meta.glob<{ RemoteSettings?: ComponentType }>('../remote/settings.tsx', { eager: true }),
)?.RemoteSettings;
