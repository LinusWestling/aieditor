import { createContext } from 'react';

/**
 * "Open this file in Preview" requests from anywhere (a `preview:` link in agent text).
 * The Preview tab may not be mounted yet, so the request waits here until it takes it.
 */
let pending: string | null = null;

/**
 * Overrides where a `preview:` link opens. Unset (desktop), a link selects the file in the Preview tab; the phone
 * chat provides one that shows the file in a temporary sheet over the chat. Receives `previewPath(href)`.
 */
export const PreviewOpener = createContext<((path: string) => void) | null>(null);
const subs = new Set<() => void>();

/** Links written as `[label](preview:docs/x.html)` or `[label](preview:/abs/path/x.html)`. */
export const PREVIEW_SCHEME = /^preview:/i;

/** The file path inside a `preview:` href: `preview:docs/x.html`, `preview:///abs/x.html`, `%20` decoded. */
export function previewPath(href: string): string {
  const raw = href
    .trim()
    .replace(PREVIEW_SCHEME, '')
    .replace(/^\/\/(?=\/)/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function requestPreview(href: string): void {
  pending = previewPath(href);
  for (const f of subs) f();
}

/** Keep waiting, but for a better-known path (the absolute form once located); no subscribers are woken. */
export function replacePreview(p: string): void {
  if (pending !== null) pending = p;
}

/** Take the waiting request, if any. */
export function takePreview(): string | null {
  const p = pending;
  pending = null;
  return p;
}

export function peekPreview(): string | null {
  return pending;
}

export function onPreviewRequest(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** Repo-relative form of a requested path: absolute paths inside the repo lose the repo prefix. */
export function repoRelative(p: string, repoPath: string | undefined): string {
  const clean = p.replace(/^\.\//, '');
  const root = repoPath?.replace(/[\\/]+$/, '');
  if (root && clean.startsWith(`${root}/`)) return clean.slice(root.length + 1);
  return clean;
}

export function dirOf(abs: string): string {
  return abs.slice(0, abs.lastIndexOf('/')) || '/';
}

/** What to do for a requested file that is not in the open repository's list. */
export type LocateStep =
  | { do: 'missing' }
  | { do: 'here' }
  | { do: 'switch-known'; repoId: string }
  | { do: 'open-folder'; folder: string }
  | { do: 'ask-user'; folder: string };

/** Pure decision on the daemon's `preview.locate` answer; `desktop` is the only role that may `repo.open`. */
export function locateStep(
  found: { abs: string; repoId: string | null } | null,
  currentRepoId: string | undefined,
  desktop: boolean,
): LocateStep {
  if (!found) return { do: 'missing' };
  if (found.repoId && found.repoId === currentRepoId) return { do: 'here' };
  if (found.repoId) return { do: 'switch-known', repoId: found.repoId };
  const folder = dirOf(found.abs);
  return desktop ? { do: 'open-folder', folder } : { do: 'ask-user', folder };
}
