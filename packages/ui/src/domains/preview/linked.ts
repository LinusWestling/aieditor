import type { PreviewItem } from '@aieditor/shared';
import { repoRelative } from '../../state/previewLink.ts';

/** Where a `preview:` link points, as far as it is known yet. */
export type LinkedPreview =
  | { state: 'loading' }
  | { state: 'item'; item: PreviewItem }
  | { state: 'missing'; message: string };

/**
 * Pure resolution of a `preview:` link's file to a preview item without switching repositories:
 * first the open repository's list, then the daemon's `preview.locate` answer and, for a file in another
 * known repository, that repository's list. `undefined` inputs are still loading; `null` means "not asked".
 */
export function linkedPreview(i: {
  /** The requested path, repo-relative when it is inside the open repository. */
  want: string;
  items: PreviewItem[] | undefined;
  repoId: string | undefined;
  located: { abs: string; repoId: string | null } | null | undefined;
  other: { path: string; items: PreviewItem[] } | undefined;
}): LinkedPreview {
  if (!i.items) return { state: 'loading' };
  const hit = i.items.find((x) => x.path === i.want);
  if (hit) return { state: 'item', item: hit };
  if (i.located === undefined) return { state: 'loading' };
  const missing = { state: 'missing', message: `Not a previewable file: ${i.want}` } as const;
  if (!i.located || i.located.repoId === i.repoId) return missing;
  if (!i.located.repoId)
    return { state: 'missing', message: `${i.located.abs} is not in a repository this app knows.` };
  if (!i.other) return { state: 'loading' };
  const rel = repoRelative(i.located.abs, i.other.path);
  const other = i.other.items.find((x) => x.path === rel);
  return other ? { state: 'item', item: other } : missing;
}
