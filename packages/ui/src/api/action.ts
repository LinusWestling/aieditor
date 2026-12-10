import { useCallback, useRef, useState } from 'react';
import { useApp } from '../state/app.tsx';

export type Attempt<R> = { ok: true; value: R } | { ok: false; error: Error };

/** Run `fn`; an error is shown with `toast` instead of thrown. */
export async function attempt<R>(
  fn: () => Promise<R>,
  toast: (text: string, level: 'error') => void,
): Promise<Attempt<R>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e));
    toast(error.message, 'error');
    return { ok: false, error };
  }
}

/**
 * A mutation with a busy flag and the error toast: `const [run, busy] = useAction(async (id) => api.call(...))`.
 * `run` resolves to the result, or `undefined` when it failed (the error was toasted). `busy` is true while
 * any run is in flight; `run` is stable and always calls the latest `fn`.
 */
export function useAction<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
): [run: (...args: A) => Promise<R | undefined>, busy: boolean] {
  const { toast } = useApp();
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const inFlight = useRef(0);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (...args: A) => {
    inFlight.current++;
    setBusy(true);
    const r = await attempt(
      () => fnRef.current(...args),
      (t, l) => toastRef.current(t, l),
    );
    if (--inFlight.current === 0) setBusy(false);
    return r.ok ? r.value : undefined;
  }, []);
  return [run, busy];
}
