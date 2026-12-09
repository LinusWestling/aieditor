import type { ProviderId } from '@aieditor/shared';

/** The provider as a tiny hued dot: the quiet replacement for the CC / Cx monogram. */
export function ProviderDot({ provider }: { provider: ProviderId }) {
  return (
    <i
      className={`pdot ${{ claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' }[provider]}`}
      aria-hidden="true"
    />
  );
}
