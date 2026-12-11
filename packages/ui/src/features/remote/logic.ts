import type { RemoteProviderId, RemoteProviderInfo } from '@aieditor/shared';

export type RemoteChoice = RemoteProviderId | 'none';

export const TAILSCALE_DOWNLOAD_URL = 'https://tailscale.com/download';
export const TAILSCALE_DNS_URL = 'https://login.tailscale.com/admin/dns';
export const TAILSCALE_PHONE_SETUP =
  'On your phone, install Tailscale, sign in to the same Tailscale network as this computer, and connect before scanning the pairing code.';

export function tailscaleSetupCheck(
  info: RemoteProviderInfo | undefined,
  loading: boolean,
  failed: boolean,
): 'checking' | 'error' | 'install' | 'connect' | 'https' | 'ready' {
  if (!info) return loading ? 'checking' : failed ? 'error' : 'install';
  if (!info.installed) return 'install';
  if (!info.ready) return 'connect';
  return info.httpsReady ? 'ready' : 'https';
}

export function tailscaleConsentUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      (url.hostname === 'tailscale.com' || url.hostname.endsWith('.tailscale.com'))
    ) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}
