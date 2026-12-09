import type { ComponentType } from 'react';

/**
 * W5's remote UI, picked up when it is part of the build. Matched by file name so a build without it still
 * shows an honest "not part of this build" note. Contract (W5): `features/remote/settings.tsx` exports
 * `RemoteSettings` (no props, body only, setup and pairing open in place); `features/remote/onboarding.tsx`
 * exports `RemoteOnboardingRemote` and `RemoteOnboardingPair` (body only, no title or footer).
 */
const one = <T,>(mods: Record<string, T>): T | undefined => Object.values(mods)[0];

export interface RemoteOnboardingProps {
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}

export const RemoteSettings: ComponentType | undefined = one(
  import.meta.glob<{ RemoteSettings?: ComponentType }>('../remote/settings.tsx', { eager: true }),
)?.RemoteSettings;

const onboarding = one(
  import.meta.glob<{
    RemoteOnboardingRemote?: ComponentType<RemoteOnboardingProps>;
    RemoteOnboardingPair?: ComponentType<RemoteOnboardingProps>;
  }>('../remote/onboarding.tsx', { eager: true }),
);

export const RemoteOnboardingRemote = onboarding?.RemoteOnboardingRemote;
export const RemoteOnboardingPair = onboarding?.RemoteOnboardingPair;
