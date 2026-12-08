import type { EventMap, EventTopic, MethodName, MethodParams, MethodResult } from '@aieditor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/app.tsx';
import { ApiError } from './client.ts';

export interface RpcState<T> {
  data: T | undefined;
  error: ApiError | Error | undefined;
  loading: boolean;
  reload: () => void;
}

/** Call a method when connected and whenever `params` change (compared by JSON). Pass null to skip. */
export function useRpc<M extends MethodName>(
  method: M,
  params: MethodParams<M> | null,
): RpcState<MethodResult<M>> {
  const { api, conn } = useApp();
  const [state, setState] = useState<{ data?: MethodResult<M>; error?: Error; loading: boolean }>({
    loading: true,
  });
  const [tick, setTick] = useState(0);
  const key = params === null ? null : JSON.stringify(params);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands in for params; tick forces reload.
  useEffect(() => {
    if (key === null || conn !== 'open') return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    api.call(method, JSON.parse(key)).then(
      (data) => live && setState({ data, loading: false }),
      (error: Error) => live && setState({ error, loading: false }),
    );
    return () => {
      live = false;
    };
  }, [api, conn, method, key, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, error: state.error, loading: state.loading, reload };
}

/** Subscribe to a daemon event topic for the component's lifetime. */
export function useEvent<T extends EventTopic>(topic: T, cb: (data: EventMap[T]) => void): void {
  const { api } = useApp();
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => api.on(topic, (d) => ref.current(d)), [api, topic]);
}

export const isNotImplemented = (e: unknown): boolean =>
  e instanceof ApiError && e.code === 'not_implemented';
