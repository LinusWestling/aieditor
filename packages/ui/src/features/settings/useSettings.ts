import type { Settings } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';

/** App settings with a `patch` that reports validation errors from the daemon as a toast. */
export function useSettings(): {
  settings: Settings | undefined;
  patch: (p: Record<string, unknown>) => Promise<boolean>;
} {
  const { api, toast } = useApp();
  const rpc = useRpc('settings.get', {});
  const [settings, setSettings] = useState<Settings | undefined>();
  useEffect(() => setSettings(rpc.data), [rpc.data]);
  useEvent('settings.changed', setSettings);
  const patch = useCallback(
    async (p: Record<string, unknown>) => {
      try {
        setSettings(await api.call('settings.set', { patch: p }));
        return true;
      } catch (e) {
        toast((e as Error).message, 'error');
        return false;
      }
    },
    [api, toast],
  );
  return { settings, patch };
}
