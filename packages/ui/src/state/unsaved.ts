/**
 * Work that a window reload would lose. Anything with local, unsaved state marks itself here
 * (`useUnsaved('editor', dirty)`); the stale-build reload waits while any is set (shell/StaleBuild.tsx).
 * Typed-but-unsent text in a textbox counts too, found by looking at the page.
 */
import { useEffect } from 'react';

const marks = new Set<string>();

export function setUnsaved(key: string, on: boolean): void {
  if (on) marks.add(key);
  else marks.delete(key);
}

/** Mark `key` while `on`; cleared again when the component goes away. */
export function useUnsaved(key: string, on: boolean): void {
  useEffect(() => {
    setUnsaved(key, on);
    return () => setUnsaved(key, false);
  }, [key, on]);
}

export function hasUnsavedWork(): boolean {
  if (marks.size > 0) return true;
  for (const el of document.querySelectorAll('textarea, input[type=text]')) {
    if ((el as HTMLInputElement).value.trim() !== '' && (el as HTMLElement).offsetParent !== null)
      return true;
  }
  return false;
}
