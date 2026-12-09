import type { GitDiffFile, GitStash } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { DiffView } from './DiffView.tsx';
import { Modal } from './Modal.tsx';
import type { useGit } from './useGit.ts';
import { relTime } from './util.ts';

/** Create (message, optional untracked), view, apply, pop and drop stashes (cr-stash). */
export function StashModal({
  changedCount,
  run,
  onClose,
}: {
  changedCount: number;
  run: ReturnType<typeof useGit>;
  onClose: () => void;
}) {
  const { api, repo } = useApp();
  const [list, setList] = useState<GitStash[]>([]);
  const [message, setMessage] = useState('');
  const [untracked, setUntracked] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [diff, setDiff] = useState<GitDiffFile[] | undefined>();
  const [confirmDrop, setConfirmDrop] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    if (!repo) return;
    setList(await api.call('git.stash.list', { repoId: repo.id }));
  }, [api, repo]);
  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    setDiff(undefined);
    if (open === null || !repo) return;
    api.call('git.diff', { repoId: repo.id, commit: `stash@{${open}}` }).then(setDiff, () => setDiff([]));
  }, [api, repo, open]);

  const act = async (
    method: 'git.stash.push' | 'git.stash.pop' | 'git.stash.apply' | 'git.stash.drop',
    params: Record<string, unknown>,
  ) => {
    setBusy(true);
    const r = await run(method, params);
    setBusy(false);
    setOpen(null);
    setConfirmDrop(null);
    await reload();
    if (r?.ok && method === 'git.stash.push') setMessage('');
  };

  return (
    <Modal title="Stash" onClose={onClose} width={640} closeButton>
      <div className="row">
        <label className="in grow">
          <input
            data-testid="stash-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Message (optional)"
            onKeyDown={(e) =>
              e.key === 'Enter' &&
              changedCount > 0 &&
              void act('git.stash.push', { message: message || undefined, includeUntracked: untracked })
            }
          />
        </label>
        <button
          type="button"
          className={`btn pri${changedCount === 0 || busy ? ' dis' : ''}`}
          disabled={changedCount === 0 || busy}
          data-testid="stash-push"
          onClick={() =>
            act('git.stash.push', { message: message || undefined, includeUntracked: untracked })
          }
        >
          Stash {changedCount} file{changedCount === 1 ? '' : 's'}
        </button>
      </div>
      <label className="row sm" style={{ cursor: 'pointer' }}>
        <span
          role="checkbox"
          aria-checked={untracked}
          tabIndex={0}
          className={`chk${untracked ? ' on' : ''}`}
          onClick={() => setUntracked(!untracked)}
          onKeyDown={(e) => e.key === ' ' && setUntracked(!untracked)}
        />
        Include untracked files
      </label>
      <div className="cap" style={{ marginTop: 'var(--s2)' }}>
        Saved
      </div>
      {list.length === 0 && <div className="t3 sm">Nothing stashed yet.</div>}
      <div className="stack" style={{ gap: 'var(--s2)', maxHeight: 340, overflow: 'auto' }}>
        {list.map((s) => (
          <div key={s.ref} className="card" data-testid="stash-row">
            <div className="row" style={{ padding: 'var(--s2) var(--s3)' }}>
              <span className="mono t3 xs">{s.ref}</span>
              <span className="sm grow ell">{s.message}</span>
              <span className="t3 xs">{relTime(s.date)}</span>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => setOpen(open === s.index ? null : s.index)}
              >
                {open === s.index ? 'Hide' : 'View'}
              </button>
              <button
                type="button"
                className="btn sm ghost"
                disabled={busy}
                onClick={() => act('git.stash.apply', { index: s.index })}
              >
                Apply
              </button>
              <button
                type="button"
                className="btn sm"
                disabled={busy}
                onClick={() => act('git.stash.pop', { index: s.index })}
              >
                Pop
              </button>
              {confirmDrop === s.index ? (
                <button
                  type="button"
                  className="btn sm danger fillb"
                  disabled={busy}
                  onClick={() => act('git.stash.drop', { index: s.index })}
                >
                  Drop for good
                </button>
              ) : (
                <button
                  type="button"
                  className="btn icon sm ghost danger"
                  title="Drop…"
                  onClick={() => setConfirmDrop(s.index)}
                >
                  <Icon name="trash" size="s" />
                </button>
              )}
            </div>
            {open === s.index && (
              <div style={{ borderTop: '1px solid var(--line)', maxHeight: 260, overflow: 'auto' }}>
                {!diff && (
                  <div className="t3 sm" style={{ padding: 'var(--s3)' }}>
                    Loading…
                  </div>
                )}
                {diff?.length === 0 && (
                  <div className="t3 sm" style={{ padding: 'var(--s3)' }}>
                    No tracked changes in this stash.
                  </div>
                )}
                {diff?.map((f) => (
                  <div key={f.path}>
                    <div className="mono b sm" style={{ padding: 'var(--s2) var(--s3)' }}>
                      {f.path}
                    </div>
                    <DiffView file={f} layout="uni" mode="none" handlers={{}} />
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
