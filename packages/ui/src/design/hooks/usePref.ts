import { useState } from 'react';

/** A value kept in localStorage. Reads and writes never throw: without storage it lives in memory. */
type Pref = string | number | boolean;

export function readPref<T extends Pref>(key: string, fallback: T, parse: (raw: string) => T): T;
export function readPref(key: string, fallback: string): string;
export function readPref(key: string, fallback: Pref, parse: (raw: string) => Pref = String): Pref {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : parse(raw);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: Pref): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage unavailable or full: the value still holds for this session.
  }
}

/** State backed by `readPref`/`writePref`; re-reads when `key` changes. */
export function usePref<T extends Pref>(
  key: string,
  fallback: T,
  parse: (raw: string) => T,
): readonly [T, (v: T) => void];
export function usePref(key: string, fallback: string): readonly [string, (v: string) => void];
export function usePref(
  key: string,
  fallback: Pref,
  parse: (raw: string) => Pref = String,
): readonly [Pref, (v: never) => void] {
  const load = () => ({ key, value: readPref(key, fallback, parse) });
  const [pref, setPref] = useState(load);
  if (pref.key !== key) setPref(load());
  const set = (value: Pref) => {
    setPref({ key, value });
    writePref(key, value);
  };
  return [pref.value, set] as const;
}
