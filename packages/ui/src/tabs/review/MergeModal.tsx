import type { GitBranch, GitMergePreview } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import { useApp } from '../../state/app.tsx';
import { pushToast } from './gitToast.tsx';
import { Modal } from './Modal.tsx';
import type { useGit } from './useGit.ts';

/** Pick a branch, see what a merge would do (and which files would conflict) before starting (cr-merge). */
export function MergeModal({
  current,
  run,
  onClose,
}: {
  current: string | null;
  run: ReturnType<typeof useGit>;
  onClose: () => void;
}) {
  const { api, repo } = useApp();
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [from, setFrom] = useState<string | null>(null);
  const [preview, setPreview] = useState<GitMergePreview | undefined>();
  const [err, setErr] = useState<string | undefined>();
  const [removeWt, setRemoveWt] = useState(true);
  const [busy, setBusy] = useState(false);
  const pick = usePopover();

  useEffect(() => {
    if (!repo) return;
    api.call('git.branches', { repoId: repo.id }).then(
      (b) => {
        const others = b.filter((x) => x.name !== current);
        setBranches(others);
        setFrom((f) => f ?? others.find((x) => !x.remote)?.name ?? others[0]?.name ?? null);
      },
      () => {},
    );
  }, [api, repo, current]);

  useEffect(() => {
    setPreview(undefined);
    setErr(undefined);
    if (!from || !repo) return;
    let live = true;
    api.call('git.merge.preview', { repoId: repo.id, ref: from }).then(
      (p) => live && setPreview(p),
      (e: Error) => live && setErr(e.message),
    );
    return () => {
      live = false;
    };
  }, [api, repo, from]);

  const chosen = branches.find((b) => b.name === from);
  const canMerge = !!from && !!preview && !preview.upToDate && !busy;

  const merge = async () => {
    if (!from || !repo) return;
    setBusy(true);
    const r = await run('git.merge', { ref: from });
    if (r?.ok && removeWt && chosen?.worktreePath) {
      try {
        await api.call('worktree.remove', { repoId: repo.id, path: chosen.worktreePath });
      } catch (e) {
        pushToast({
          ok: false,
          title: 'Merged, but the worktree was not removed',
          output: (e as Error).message,
        });
      }
    }
    setBusy(false);
    onClose();
  };

  return (
    <Modal
      title={`Merge into ${current ?? 'HEAD'}`}
      glyph="merge"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn pri${canMerge ? '' : ' dis'}`}
            disabled={!canMerge}
            onClick={merge}
            data-testid="merge-confirm"
          >
            Merge
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="merge-from">From</label>
        <div ref={pick.ref} style={{ position: 'relative' }}>
          <button
            type="button"
            id="merge-from"
            className="pill"
            style={{ height: 28 }}
            onClick={pick.toggle}
            data-testid="merge-from"
          >
            <Icon name={chosen?.worktreePath ? 'wt' : 'branch'} size="s" />
            <span className="mono sm">{from ?? 'choose a branch'}</span>
            <Icon name="cd" size="s" />
          </button>
          {pick.open && (
            <div className="pop" style={{ left: 0, top: 34, width: 320, maxHeight: 260, overflow: 'auto' }}>
              {branches.map((b) => (
                <button
                  type="button"
                  key={b.name}
                  className={`it${b.name === from ? ' on' : ''}`}
                  onClick={() => {
                    setFrom(b.name);
                    pick.setOpen(false);
                  }}
                >
                  <Icon name={b.worktreePath ? 'wt' : 'branch'} size="s" />
                  <span className="mono sm">{b.name}</span>
                  <span className="sp" />
                  <span className="t3 xs">{b.remote ? 'remote' : b.worktreePath ? 'worktree' : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {err && <div className="bad-t sm">{err}</div>}
      {preview && (
        <div className="card pad stack" style={{ gap: 4 }} data-testid="merge-preview">
          {preview.upToDate ? (
            <div className="sm">
              {current} already contains {preview.ref}: nothing to merge.
            </div>
          ) : (
            <div className="sm">
              {preview.commits} commit{preview.commits === 1 ? '' : 's'} · {preview.filesChanged} file
              {preview.filesChanged === 1 ? '' : 's'} changed
              {preview.fastForward ? ' · fast-forward' : ''}
            </div>
          )}
          {preview.conflicts.length > 0 && (
            <div className="row sm warn-t">
              <Icon name="warn" size="s" />
              {preview.conflicts.length} file{preview.conflicts.length === 1 ? '' : 's'} will conflict:{' '}
              <span className="mono">
                {preview.conflicts.slice(0, 3).join(', ')}
                {preview.conflicts.length > 3 ? '…' : ''}
              </span>
            </div>
          )}
          {!preview.predicted && (
            <div className="t3 xs">
              This Git is too old to predict conflicts; Git will tell you when it stops.
            </div>
          )}
        </div>
      )}
      {chosen?.worktreePath && (
        <label className="row sm" style={{ cursor: 'pointer' }}>
          <span
            role="checkbox"
            aria-checked={removeWt}
            tabIndex={0}
            className={`chk${removeWt ? ' on' : ''}`}
            onClick={() => setRemoveWt(!removeWt)}
            onKeyDown={(e) => e.key === ' ' && setRemoveWt(!removeWt)}
          />
          Remove the worktree after a clean merge
        </label>
      )}
      <div className="t3 xs">
        Uncommitted changes stay where they are. If they touch the same files, Git stops and tells you.
      </div>
    </Modal>
  );
}
