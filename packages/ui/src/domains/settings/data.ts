import {
  type ApprovalMode,
  type BackendId,
  DEFAULT_APPROVAL_MODE,
  resolveDefaultMode,
  type Settings,
} from '@aieditor/shared';
import { useCallback } from 'react';
import { attempt } from '../../api/action.ts';
import { createLiveValue, useLiveValue } from '../../api/live.ts';
import { useApp } from '../../state/app.tsx';

/** The computer's settings, one shared store kept current by `settings.changed`. */
export const settingsStore = createLiveValue({
  method: 'settings.get',
  params: {},
  on: { 'settings.changed': (s) => s },
});

/** App settings with a `patch` that shows the daemon's validation errors as a toast and resolves to success. */
export function useSettings(): {
  settings: Settings | undefined;
  patch: (p: Record<string, unknown>) => Promise<boolean>;
} {
  const { api, toast } = useApp();
  const { value, set } = useLiveValue(settingsStore);
  const patch = useCallback(
    async (p: Record<string, unknown>) => {
      const r = await attempt(() => api.call('settings.set', { patch: p }), toast);
      if (r.ok) set(r.value);
      return r.ok;
    },
    [api, toast, set],
  );
  return { settings: value, patch };
}

const FALLBACK: Parameters<typeof resolveDefaultMode>[0] = {
  defaultMode: DEFAULT_APPROVAL_MODE,
  perProviderMode: {},
  backends: {},
};

/**
 * Default approval mode for new sessions (Settings → Approvals). With a backend it is that backend's own
 * default, else its provider's, else the app default (D34).
 */
export function useDefaultMode(backend?: BackendId): ApprovalMode {
  const s = useLiveValue(settingsStore).value ?? FALLBACK;
  return backend ? resolveDefaultMode(s, backend) : s.defaultMode;
}
