import type { RemoteProviderInfo } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { tailscaleConsentUrl, tailscaleSetupCheck } from './logic.ts';

const running: RemoteProviderInfo = { id: 'tailscale', installed: true, ready: true };

describe('tailscaleSetupCheck', () => {
  it('distinguishes a missing installation from a failed or pending detection', () => {
    expect(tailscaleSetupCheck(undefined, true, false)).toBe('checking');
    expect(tailscaleSetupCheck(undefined, false, true)).toBe('error');
    expect(tailscaleSetupCheck({ ...running, installed: false, ready: false }, false, false)).toBe('install');
  });

  it('requires a connected client even when certificates are enabled', () => {
    expect(tailscaleSetupCheck({ ...running, ready: false, httpsReady: true }, false, false)).toBe('connect');
  });

  it('moves from the HTTPS setup step to ready after detection sees certificates', () => {
    expect(tailscaleSetupCheck({ ...running, httpsReady: false }, false, false)).toBe('https');
    expect(tailscaleSetupCheck({ ...running, httpsReady: true }, false, false)).toBe('ready');
  });
});

describe('tailscaleConsentUrl', () => {
  it('only links to HTTPS on the Tailscale domain', () => {
    const consent = 'https://login.tailscale.com/f/serve?node=abc';
    expect(tailscaleConsentUrl(consent)).toBe(consent);
    expect(tailscaleConsentUrl('https://tailscale.com/serve')).toBe('https://tailscale.com/serve');
    for (const url of [
      'http://login.tailscale.com/serve',
      'https://tailscale.com.example.org/serve',
      'https://nottailscale.com/serve',
      'https://tailscale.com@example.org/serve',
      'javascript:alert(1)',
    ]) {
      expect(tailscaleConsentUrl(url)).toBeUndefined();
    }
  });
});
