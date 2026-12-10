import { useState } from 'react';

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

export function writePref(key: string, value: Pref) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Preferences still work in memory when storage is unavailable.
  }
}

export function usePref<T extends Pref>(key: string, fallback: T, parse: (raw: string) => T): readonly [T, (v: T) => void];
export function usePref(key: string, fallback: string): readonly [string, (v: string) => void];
export function usePref(key: string, fallback: Pref, parse: (raw: string) => Pref = String) {
  const load = () => ({ key, value: readPref(key, fallback, parse) });
  const [pref, setPref] = useState(load);
  if (pref.key !== key) setPref(load());
  return [pref.value, (value: Pref) => {
    setPref({key, value});
    writePref(key, value);
  }] as const;
}
