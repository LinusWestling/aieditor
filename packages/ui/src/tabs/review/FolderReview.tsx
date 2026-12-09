import type { GitStatus, RepoChild, RepoInfo } from '@aieditor/shared';
import { APP_NAME } from '@aieditor/shared';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { RepoOverride, useApp } from '../../state/app.tsx';
import { repoLabel } from '../../state/repoLabel.ts';
import { ReviewTab } from './ReviewTab.tsx';

const pickKey = (folderId: string) => `${APP_NAME}.folderReview.${folderId}`;

/** Which repository to review: the one chosen last in this folder if it is still there, else the first (changed ones come first). */
export function pickChild(kids: RepoChild[], wanted: string | null): RepoChild | undefined {
  return kids.find((k) => k.id === wanted) ?? kids[0];
}

/** "12 changed" / "clean". */
export const changedText = (n: number) => (n === 0 ? 'clean' : `${n} changed`);

function Picker({
  kids,
  labelOf,
  selected,
  onPick,
  onRefresh,
  busy,
}: {
  kids: RepoChild[];
  labelOf: (k: RepoChild) => string;
  selected: string | undefined;
  onPick: (id: string) => void;
  onRefresh: () => void;
  busy: boolean;
}) {
  return (
    <div className="fr-pick" data-testid="folder-picker">
      <div className="fr-h">
        <span className="t3 sm">
          {kids.length} {kids.length === 1 ? 'repository' : 'repositories'}
        </span>
        <span className="sp" />
        <button
          type="button"
          className="btn icon sm ghost"
          title="Look for repositories again"
          aria-label="Rescan folder"
          disabled={busy}
          onClick={onRefresh}
          data-testid="folder-rescan"
        >
          <Icon name="refresh" size="s" />
        </button>
      </div>
      {kids.length > 0 && (
        <div className="fr-list" role="listbox" aria-label="Repositories">
          {kids.map((k) => (
            <button
              type="button"
              role="option"
              aria-selected={k.id === selected}
              key={k.id}
              className={`fr-it${k.id === selected ? ' on' : ''}`}
              title={k.branch ? `${k.path} · ${k.branch}` : k.path}
              onClick={() => onPick(k.id)}
              data-testid="folder-repo"
            >
              <span className="n">{labelOf(k)}</span>
              <span className={`c${k.changed > 0 ? ' ch' : ''}`}>{changedText(k.changed)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Code review for a folder workspace (not a git repository): pick one of the repositories inside, then the usual
 * review tab shows that repository. The app's active workspace stays the folder.
 */
export function FolderReview() {
  const { api, repo } = useApp();
  const folderId = repo?.id;
  const [kids, setKids] = useState<RepoChild[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [wanted, setWanted] = useState<string | null>(() => {
    try {
      return folderId ? localStorage.getItem(pickKey(folderId)) : null;
    } catch {
      return null;
    }
  });
  const load = useCallback(
    (refresh = false) => {
      if (!folderId) return;
      setScanning(true);
      api
        .call('repo.children', { repoId: folderId, refresh })
        .then(setKids)
        .catch(() => setKids((k) => k ?? []))
        .finally(() => setScanning(false));
    },
    [api, folderId],
  );
  // Scan on open, then keep the counts fresh: on changes in the repositories shown and every few seconds.
  useEffect(() => {
    setKids(null);
    load();
    const t = setInterval(() => load(), 10_000);
    return () => clearInterval(t);
  }, [load]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const soon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => load(), 600);
  }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEvent('git.changed', (s) => kids?.some((k) => k.id === s.repoId) && soon());
  useEvent('fs.changed', (e) => kids?.some((k) => k.id === e.repoId) && soon());

  const child = kids ? pickChild(kids, wanted) : undefined;
  const choose = (id: string) => {
    setWanted(id);
    try {
      if (folderId) localStorage.setItem(pickKey(folderId), id);
    } catch {}
  };
  const picker = kids && (
    <Picker
      kids={kids}
      labelOf={(k) => repoLabel(k, kids)}
      selected={child?.id}
      onPick={choose}
      onRefresh={() => load(true)}
      busy={scanning}
    />
  );

  if (!kids) return <div className="panel grow" data-testid="folder-review-loading" />;
  if (!child) {
    return (
      <section className="panel grow" data-testid="folder-review-empty">
        <div className="fr-empty">
          <div className="t2">No git repositories in this folder</div>
          <div className="t3 sm">
            Code review looks up to three levels down (skipping node_modules and hidden folders). Start a
            session here and ask the agent to run <code>git init</code>, or open a repository.
          </div>
          <button type="button" className="btn sm" onClick={() => load(true)} disabled={scanning}>
            Look again
          </button>
        </div>
      </section>
    );
  }
  return <ChildReview key={child.id} childId={child.id} picker={picker} />;
}

/** The review tab for one repository inside the folder. */
function ChildReview({ childId, picker }: { childId: string; picker: ReactNode }) {
  const info = useRpc('repo.get', { repoId: childId });
  const statusRpc = useRpc('git.status', { repoId: childId });
  const [status, setStatus] = useState<GitStatus | undefined>();
  useEffect(() => setStatus(statusRpc.data), [statusRpc.data]);
  useEvent('git.changed', (s) => s.repoId === childId && setStatus(s));
  const repo: RepoInfo | undefined = info.data;
  if (!repo) return <div className="panel grow" />;
  return (
    <RepoOverride repo={repo}>
      <ReviewTab status={status} error={statusRpc.error} reload={statusRpc.reload} picker={picker} />
    </RepoOverride>
  );
}
