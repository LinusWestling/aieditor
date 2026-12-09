import { useEffect, useRef } from 'react';
import { PairPanel } from './PairPanel.tsx';
import { RemoteSetup } from './RemoteSetup.tsx';

/** Contract with W7's onboarding: body only; the host renders the title, subtitle and footer. */
export interface RemoteOnboardingProps {
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}

/** ob-remote / ob-remote-cf body: provider choice, detection, Turn on / Cloudflare setup. */
export function RemoteOnboardingRemote({ onNext, onSkip }: RemoteOnboardingProps) {
  return <RemoteSetup bare onDone={onNext} onSkip={onSkip} />;
}

/** ob-pair body: QR, code, words check. Moves on by itself shortly after a phone is paired. */
export function RemoteOnboardingPair({ onNext }: RemoteOnboardingProps) {
  const next = useRef(onNext);
  next.current = onNext;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <PairPanel
      onPaired={() => {
        timer.current = setTimeout(() => next.current(), 1500);
      }}
    />
  );
}
