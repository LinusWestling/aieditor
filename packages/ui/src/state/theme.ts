import { APP_NAME, type ThemePref } from '@aieditor/shared';

/** D29: Dark glass = dark, Spatial light = light. Follows the OS unless overridden. */
const KEY = `${APP_NAME}.theme`;
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'dark' || v === 'light' ? v : 'system';
}

export function applyTheme(pref: ThemePref): void {
  const resolved = pref === 'system' ? (media().matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.pref = pref;
}

export function setThemePref(pref: ThemePref): void {
  if (pref === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, pref);
  applyTheme(pref);
}

/** Re-apply when the OS theme changes while on "System". */
export function watchSystemTheme(): () => void {
  const m = media();
  const fn = () => applyTheme(getThemePref());
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
}
