import type { ProviderId } from '@aieditor/shared';

import {providerHue} from "./Icon.tsx";

/** The provider as a tiny hued dot: the quiet replacement for the CC / Cx monogram. */
export function ProviderDot({ provider }: { provider: ProviderId }) {
  return (
    <i
      className={`pdot ${providerHue(provider)}`}
      aria-hidden="true"
    />
  );
}
