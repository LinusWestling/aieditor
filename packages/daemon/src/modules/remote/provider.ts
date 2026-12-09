import type { RemoteProviderId, RemoteProviderInfo, RemoteSetupStep } from '@aieditor/shared';

export interface StartOptions {
  appPort: number;
  /** Isolated dev-server preview proxy (W6). Exposed on its own origin, never the app origin (§4.6). */
  previewPort: number | null;
  hostname?: string;
  accessEmail?: string;
  /** Setup progress for the onboarding checklist; `actionUrl` = a page the user must open. */
  onStep(step: RemoteSetupStep, actionUrl?: string): void;
  /** The provider's child died after start (crash, logout, network). */
  onFailure(error: string): void;
}

export interface Started {
  appUrl: string;
  previewUrl: string | null;
}

/** A remote provider proxies public HTTPS → 127.0.0.1. The daemon never binds a public interface. */
export interface RemoteProvider {
  readonly id: RemoteProviderId;
  /** Shown while enabled (e.g. the Certificate Transparency note). */
  readonly warning?: string;
  detect(): Promise<RemoteProviderInfo>;
  start(opts: StartOptions): Promise<Started>;
  /** The preview proxy port changed: re-expose it. Returns the preview origin or null. */
  setPreviewPort(port: number | null): Promise<string | null>;
  stop(): Promise<void>;
}

export class ProviderError extends Error {
  readonly actionUrl?: string;
  constructor(message: string, actionUrl?: string) {
    super(message);
    this.actionUrl = actionUrl;
  }
}

export const firstUrl = (line: string, host: RegExp): string | undefined => {
  for (const m of line.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    try {
      if (host.test(new URL(m[0]).hostname)) return m[0];
    } catch {}
  }
  return undefined;
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
