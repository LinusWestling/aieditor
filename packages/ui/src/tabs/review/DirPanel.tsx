import type { FileEntry } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { withIgnoreLine } from './gitignore.ts';

/**
 * Selecting an untracked directory row (`app/`): a nested Git repository gets "open it" / "ignore it";
 * a plain folder lists what is in it. There is no text diff for either.
 */
export function DirPanel({
  path,
  nestedRepo,
  onChanged,
}: {
  path: string;
  nestedRepo: boolean;
  onChanged: () => void;
}) {
  const { api, repo, setRepo, toast } = useApp();
  const [files, setFiles] = useState<FileEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const desktop = api.role === 'desktop';
  const dir = path.replace(/\/$/, '');

  useEffect(() => {
    if (nestedRepo || !repo) return;
    let live = true;
    setFiles(null);
    api.call('fs.list', { repoId: repo.id, dir }).then(
      (l) => live && setFiles(l),
      () => live && setFiles([]),
    );
    return () => {
      live = false;
    };
  }, [api, repo, dir, nestedRepo]);

  const openAsRepo = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      setRepo(await api.call('repo.open', { path: `${repo.path.replace(/\/$/, '')}/${dir}` }));
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const ignore = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const cur = await api.call('fs.read', { repoId: repo.id, path: '.gitignore' }).then(
        (f) => f.content,
        () => '',
      );
      const next = withIgnoreLine(cur, path);
      if (next !== null) await api.call('fs.write', { repoId: repo.id, path: '.gitignore', content: next });
      toast(`Added ${path} to .gitignore`);
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!nestedRepo) {
    return (
      <div className="dirpanel" data-testid="dir-panel">
        <b className="mono">{path}</b>
        <span className="t3 sm">Untracked folder</span>
        <div className="files">
          {files === null && <span className="t3 sm">Loading…</span>}
          {files?.length === 0 && <span className="t3 sm">Empty.</span>}
          {files?.map((f) => (
            <div key={f.path} className="mono sm row" style={{ gap: 6, height: 24 }}>
              {f.type === 'dir' && <Icon name="folder" size="s" />}
              {f.name}
              {f.type === 'dir' ? '/' : ''}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="dirpanel" data-testid="nested-repo-panel">
      <b>{path} is a separate Git repository</b>
      <span className="t3 sm">
        It has its own history, so this repository can't show its changes. Open it to review them.
      </span>
      <div className="acts">
        <button
          type="button"
          className="btn pri"
          disabled={busy || !desktop}
          title={desktop ? undefined : 'Opening a repository is only available on the desktop app'}
          onClick={openAsRepo}
          data-testid="open-nested"
        >
          Open {path} as the repository
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy || !desktop}
          title={desktop ? undefined : '.gitignore can only be edited from the desktop app'}
          onClick={ignore}
          data-testid="ignore-nested"
        >
          Add to .gitignore
        </button>
      </div>
    </div>
  );
}
