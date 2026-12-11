import { useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';
import { repoRelative } from '../../state/previewLink.ts';
import { type LinkedPreview, linkedPreview } from './linked.ts';

/**
 * The preview item a `preview:` link names (`path` as `previewPath` returns it), found without switching the
 * open repository: a file in another known repository is shown from there. Fetched fresh on mount.
 */
export function useLinkedPreview(path: string): LinkedPreview {
  const { repo } = useApp();
  const want = repoRelative(path, repo?.path);
  const list = useRpc('preview.list', repo ? { repoId: repo.id } : null);
  const listed = list.data?.some((i) => i.path === want) ?? true;
  const locate = useRpc(
    'preview.locate',
    repo && list.data && !listed ? { repoId: repo.id, path: want } : null,
  );
  const otherId = locate.data?.repoId && locate.data.repoId !== repo?.id ? locate.data.repoId : null;
  const otherRepo = useRpc('repo.get', otherId ? { repoId: otherId } : null);
  const otherList = useRpc('preview.list', otherId ? { repoId: otherId } : null);
  const failed = !repo
    ? 'Open a repository to preview its files.'
    : (list.error ?? locate.error ?? otherRepo.error ?? otherList.error)?.message;
  if (failed) return { state: 'missing', message: failed };
  return linkedPreview({
    want,
    items: list.data,
    repoId: repo?.id,
    located: locate.loading ? undefined : (locate.data ?? null),
    other:
      otherRepo.data && otherList.data ? { path: otherRepo.data.path, items: otherList.data } : undefined,
  });
}
