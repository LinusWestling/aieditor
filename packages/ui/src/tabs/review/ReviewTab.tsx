import { APP_NAME, type DiffHunk, type GitDiffFile, type GitStatus } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import { useApp } from '../../state/app.tsx';
import { useUnsaved } from '../../state/unsaved.ts';
import { BasePicker, defaultBase } from './BasePicker.tsx';
import { CommitBar } from './CommitBar.tsx';
import { ConflictView } from './ConflictView.tsx';
import { DiffView } from './DiffView.tsx';
import { DiscardModal, type DiscardTarget } from './DiscardModal.tsx';
import { EditorPane } from './EditorPane.tsx';
import { EmptyState } from './EmptyState.tsx';
import { FileBrowser } from './FileBrowser.tsx';
import { BaseList, ChangesList, type Selection, stagedEntries, unstagedEntries } from './FileList.tsx';
import { pushToast } from './gitToast.tsx';
import { LogView } from './LogView.tsx';
import { MergeModal } from './MergeModal.tsx';
import { ReviewBar, type View } from './ReviewBar.tsx';
import { StashModal } from './StashModal.tsx';
import { useDiffSet, useNarrow } from './useDiffSet.ts';
import { useGit } from './useGit.ts';
import {
  baseName,
  REVIEW_CMD,
  REVIEW_OPEN,
  type ReviewCmd,
  type ReviewOpen,
  sendReviewCmd,
  stateClass,
  stateLetter,
  takeReviewOpen,
} from './util.ts';
import './review.css';
import { WorktreeBanner } from '../../features/worktrees/WorktreeBanner.tsx';

type Screen = 'review' | 'log';
type Sidebar = 'changes' | 'base' | 'files';
type Modal = null | 'stash' | 'merge' | { discard: DiscardTarget };

const VIEW_KEY = `${APP_NAME}.reviewView`;
const readView = (): View => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'uni' || v === 'edit' ? v : 'split';
  } catch {
    return 'split';
  }
};
const baseKey = (repoId: string, branch: string | null) =>
  `${APP_NAME}.base.${repoId}.${branch ?? 'detached'}`;

/** File pill for narrow windows (sh-narrow-review): the file tree collapses into this popover. */
function FilePill({
  items,
  sel,
  onSelect,
}: {
  items: Array<{ path: string; side: Selection['side']; letter: string; cls: string }>;
  sel: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const pop = usePopover();
  const i = items.findIndex((x) => x.path === sel?.path && x.side === sel.side);
  const cur = items[i];
  return (
    <span ref={pop.ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="pill review-file-pill"
        style={{ height: 28 }}
        onClick={pop.toggle}
        data-testid="file-pill"
      >
        {cur && <span className={`gst ${cur.cls}`}>{cur.letter}</span>}
        <span className="mono sm ell">{sel ? baseName(sel.path) : 'No file'}</span>
        <span className="t3 xs">
          {i + 1} of {items.length}
        </span>
        <Icon name="cd" size="s" />
      </button>
      {pop.open && (
        <div className="pop" style={{ left: 0, top: 34, width: 320, maxHeight: 360, overflow: 'auto' }}>
          {items.map((x) => (
            <button
              type="button"
              key={`${x.side}:${x.path}`}
              className={`it${x.path === sel?.path && x.side === sel.side ? ' on' : ''}`}
              onClick={() => {
                onSelect({ path: x.path, side: x.side });
                pop.setOpen(false);
              }}
            >
              <span className={`gst ${x.cls}`}>{x.letter}</span>
              <span className="mono sm ell">{x.path}</span>
              <span className="sp" />
              <span className="t3 xs">{x.side === 'staged' ? 'staged' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

/**
 * Code review tab (W1): changed files with per-file and per-hunk staging, split/unified diff, diff vs a base
 * branch, commit + fetch/pull/push with visible results, history, stash, merge, the 3-way conflict resolver
 * and the light editor.
 */
export function ReviewTab({
  status,
  error,
  reload,
}: {
  status: GitStatus | undefined;
  error?: Error;
  reload: () => void;
}) {
  const { api, repo, setTab } = useApp();
  const run = useGit();
  const narrow = useNarrow();
  const [screen, setScreen] = useState<Screen>('review');
  const [sidebar, setSidebar] = useState<Sidebar>('changes');
  const [view, setViewState] = useState<View>(readView);
  const [sel, setSel] = useState<Selection | null>(null);
  // A request from another tab to open files on a side (see openInReview).
  const [want, setWant] = useState<ReviewOpen | null>(takeReviewOpen);
  const [browsePath, setBrowsePath] = useState<string | null>(null);
  const [baseRef, setBaseRef] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [fsTick, setFsTick] = useState(0);
  const [dirty, setDirty] = useState(false);
  useUnsaved('editor', dirty);
  const [baseOpen, setBaseOpen] = useState(false);
  const [baseAnchor, setBaseAnchor] = useState<HTMLElement | null>(null);

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };
  const effView: View = narrow && view === 'split' ? 'uni' : view;
  const head = status?.branch;
  const branchName = head?.branch ?? null;
  const repoId = repo?.id;

  useEvent('fs.changed', (e) => e.repoId === repoId && setFsTick((t) => t + 1));

  /* --- base branch, remembered per repo + branch (cr-base) --- */
  useEffect(() => {
    if (!repoId) return;
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(baseKey(repoId, branchName));
    } catch {}
    if (stored) {
      setBaseRef(stored);
      return;
    }
    let live = true;
    api.call('git.branches', { repoId }).then(
      (b) => live && setBaseRef(defaultBase(b, branchName)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [api, repoId, branchName]);
  const chooseBase = (b: string) => {
    setBaseRef(b);
    if (repoId) {
      try {
        localStorage.setItem(baseKey(repoId, branchName), b);
      } catch {}
    }
    setBaseOpen(false);
    setSidebar('base');
    setSel(null);
    setScreen('review');
  };

  /* --- data --- */
  const statusSig = status
    ? `${status.branch.oid}|${status.entries.map((e) => `${e.path}:${e.index}${e.worktree}`).join(',')}|${fsTick}`
    : '';
  const hasChanges = !!status && !status.clean;
  const unstaged = useDiffSet(hasChanges ? {} : null, statusSig);
  const staged = useDiffSet(hasChanges ? { staged: true } : null, statusSig);
  const baseDiff = useDiffSet(sidebar === 'base' && baseRef ? { base: baseRef } : null, statusSig);

  const stagedList = useMemo(() => (status ? stagedEntries(status) : []), [status]);
  const unstagedList = useMemo(() => (status ? unstagedEntries(status) : []), [status]);
  const items = useMemo(() => {
    if (sidebar === 'base') {
      return (baseDiff.files ?? []).map((f) => ({
        path: f.path,
        side: 'base' as const,
        letter: stateLetter(f.status),
        cls: stateClass(f.status),
      }));
    }
    return [
      ...stagedList.map((e) => ({
        path: e.path,
        side: 'staged' as const,
        letter: stateLetter(e.index),
        cls: stateClass(e.index),
      })),
      ...unstagedList.map((e) => {
        const st = e.index === 'untracked' ? 'untracked' : e.worktree;
        return { path: e.path, side: 'unstaged' as const, letter: stateLetter(st), cls: stateClass(st) };
      }),
    ];
  }, [sidebar, baseDiff.files, stagedList, unstagedList]);

  // Keep a valid selection: same file on the other side after staging, else the first file.
  useEffect(() => {
    if (sidebar === 'files') return;
    if (items.length === 0) {
      if (sel) setSel(null);
      return;
    }
    if (sel && items.some((x) => x.path === sel.path && x.side === sel.side)) return;
    const sameFile = sel && items.find((x) => x.path === sel.path);
    const pick = sameFile ?? items[0];
    if (pick) setSel({ path: pick.path, side: pick.side });
  }, [items, sel, sidebar]);

  // Open what another tab asked for: the first of its files on the requested side, else on the other side.
  useEffect(() => {
    const on = () => setWant(takeReviewOpen());
    window.addEventListener(REVIEW_OPEN, on);
    return () => window.removeEventListener(REVIEW_OPEN, on);
  }, []);
  useEffect(() => {
    if (!want) return;
    setScreen('review');
    if (sidebar !== 'changes') {
      setSidebar('changes');
      return;
    }
    if (items.length === 0) return; // status not loaded yet
    const find = (side?: string) =>
      want.paths
        .map((p) => items.find((x) => x.path === p && (side === undefined || x.side === side)))
        .find((x) => x !== undefined);
    const pick = find(want.side) ?? find();
    if (pick) setSel({ path: pick.path, side: pick.side });
    setWant(null);
  }, [want, sidebar, items]);

  const file: GitDiffFile | undefined =
    sel === null
      ? undefined
      : (sel.side === 'base' ? baseDiff.files : sel.side === 'staged' ? staged.files : unstaged.files)?.find(
          (f) => f.path === sel.path,
        );

  /* --- actions --- */
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }, []);
  const doStage = (paths: string[]) => run('git.stage', { paths });
  const doUnstage = (paths: string[]) => run('git.unstage', { paths });
  const doFetch = () => act(() => run('git.fetch'));
  const doPull = () => act(() => run('git.pull'));
  const doPush = () => act(() => run('git.push', { setUpstream: !!head?.branch && !head.upstream }));
  const askAgent = (prompt: string) => {
    void navigator.clipboard?.writeText(prompt);
    setTab('agent');
    pushToast({ ok: true, title: 'Prompt copied: paste it into a new session', output: '' });
  };

  const commit = async (message: string, push: boolean): Promise<boolean> => {
    setBusy(true);
    try {
      const r = await run(
        'git.commit',
        { message },
        {
          successActions: (res) => {
            const ahead = (res.status?.branch.ahead ?? 0) + 0;
            return [
              ...(push
                ? []
                : [
                    {
                      label: `Push ${ahead || ''}`.trim(),
                      icon: 'up',
                      primary: true,
                      run: () => void run('git.push', { setUpstream: !res.status?.branch.upstream }),
                    },
                  ]),
              { label: 'View in history', run: () => sendReviewCmd('log') },
            ];
          },
        },
      );
      if (!r?.ok) return false;
      if (push) await run('git.push', { setUpstream: !r.status?.branch.upstream });
      return true;
    } finally {
      setBusy(false);
    }
  };

  const hunkHandlers = (path: string) => ({
    onStage: (h: DiffHunk) => void run('git.stage', { hunks: [{ path, hunkIds: [h.id] }] }),
    onUnstage: (h: DiffHunk) => void run('git.unstage', { hunks: [{ path, hunkIds: [h.id] }] }),
    onDiscard: (h: DiffHunk) =>
      setModal({
        discard: {
          kind: 'hunk',
          path,
          hunkId: h.id,
          added: h.lines.filter((l) => l.kind === 'add').length,
          removed: h.lines.filter((l) => l.kind === 'del').length,
          label: /^@@ [^@]+@@ ?(.*)$/.exec(h.header)?.[1] ?? '',
        },
      }),
  });

  const confirmDiscard = async (t: DiscardTarget) => {
    setModal(null);
    if (t.kind === 'hunk')
      await run('git.discard', { hunks: [{ path: t.path, hunkIds: [t.hunkId] }] }, { toast: true });
    else if (t.kind === 'file') await run('git.discard', { paths: [t.path] }, { toast: true });
    else await run('git.discard', {}, { toast: true });
  };

  /* --- commands from the ⋯ menu, branch pill, toasts and the palette --- */
  useEffect(() => {
    const on = (e: Event) => {
      const cmd = (e as CustomEvent<ReviewCmd>).detail;
      if (cmd === 'log') setScreen('log');
      else if (cmd === 'changes') {
        setScreen('review');
        setSidebar('changes');
      } else if (cmd === 'stash') setModal('stash');
      else if (cmd === 'merge') setModal('merge');
      else if (cmd === 'base') {
        setScreen('review');
        setSidebar('base');
        setTimeout(() => setBaseOpen(true), 0);
      } else if (cmd === 'discard-all')
        setModal({ discard: { kind: 'all', count: status?.entries.length ?? 0 } });
    };
    window.addEventListener(REVIEW_CMD, on);
    return () => window.removeEventListener(REVIEW_CMD, on);
  }, [status?.entries.length]);

  const bar = (title: React.ReactNode, o: { view?: View | undefined; extra?: React.ReactNode } = {}) => (
    <ReviewBar
      title={title}
      view={o.view}
      onView={(v) => {
        setView(v);
        if (sidebar === 'files') setSidebar('changes');
      }}
      narrow={narrow}
      status={status}
      busy={busy}
      onFetch={() => void doFetch()}
      onPull={() => void doPull()}
      onPush={() => void doPush()}
      onCmd={(c) => (c === 'new-branch' ? sendReviewCmd('new-branch') : sendReviewCmd(c))}
      extra={o.extra}
    />
  );

  if (!repo) {
    return (
      <section className="panel grow" style={{ position: 'relative' }}>
        <div className="empty t3">Open a repository to review changes.</div>
      </section>
    );
  }
  if (!status) {
    return (
      <section className="panel grow" style={{ position: 'relative' }} data-testid="review-tab">
        <div className="empty t3 sm">{error ? error.message : 'Reading the repository…'}</div>
        {error && (
          <button type="button" className="btn" onClick={reload}>
            Retry
          </button>
        )}
      </section>
    );
  }

  /* --- merge in progress: the resolver replaces the diff view --- */
  if (status.operation || status.counts.conflicted > 0) {
    return <ConflictView status={status} run={run} onAskAgent={askAgent} />;
  }

  const modals = (
    <>
      {modal === 'stash' && (
        <StashModal changedCount={status.entries.length} run={run} onClose={() => setModal(null)} />
      )}
      {modal === 'merge' && <MergeModal current={branchName} run={run} onClose={() => setModal(null)} />}
      {modal && typeof modal === 'object' && 'discard' in modal && (
        <DiscardModal
          target={modal.discard}
          onCancel={() => setModal(null)}
          onConfirm={() => void confirmDiscard(modal.discard)}
        />
      )}
    </>
  );

  if (screen === 'log') {
    return (
      <>
        <LogView bar={(t) => bar(t)} headOid={head?.oid} run={run} onBack={() => setScreen('review')} />
        {modals}
      </>
    );
  }

  const counts = status.counts;
  const changedCount = status.entries.length;
  const editing = effView === 'edit' || sidebar === 'files';
  const editPath = sidebar === 'files' ? browsePath : sel?.path;
  const editable = editPath && !(file?.status === 'deleted' && sidebar !== 'files');

  const titleNode = (
    <>
      {narrow && sidebar !== 'files' && items.length > 0 ? (
        <FilePill items={items} sel={sel} onSelect={setSel} />
      ) : (
        <span className="mono b ell" data-testid="file-title">
          {editPath ?? sel?.path ?? (sidebar === 'files' ? 'Pick a file to edit' : 'No file selected')}
        </span>
      )}
      {sidebar === 'base' && baseRef && branchName && (
        <span className="chip mono">
          {baseRef}…{branchName}
        </span>
      )}
      {editing && dirty && (
        <span className="chip warn" data-testid="unsaved-chip">
          ● unsaved
        </span>
      )}
    </>
  );

  const discardBtn =
    sel?.side === 'unstaged' && file && !editing ? (
      <button
        type="button"
        className="btn sm ghost danger"
        data-testid="discard-file"
        onClick={() =>
          setModal({ discard: { kind: 'file', path: file.path, untracked: file.status === 'untracked' } })
        }
      >
        <Icon name="trash" size="s" />
        Discard…
      </button>
    ) : null;

  const mainBody = (() => {
    if (editing) {
      if (!editable)
        return (
          <div className="empty t3 sm">
            {sidebar === 'files'
              ? 'Choose a file in the tree to edit it.'
              : 'This file was deleted: nothing to edit.'}
          </div>
        );
      return (
        <EditorPane
          key={editPath}
          path={editPath as string}
          onDirty={setDirty}
          onSaved={() => setFsTick((t) => t + 1)}
        />
      );
    }
    if (status.clean && sidebar === 'changes') {
      return (
        <div className="fill">
          <EmptyState
            status={status}
            onCompare={() => sendReviewCmd('base')}
            onHistory={() => setScreen('log')}
            onAgent={() => setTab('agent')}
          />
        </div>
      );
    }
    if (!sel || !file) {
      const loading = unstaged.loading || staged.loading || baseDiff.loading;
      return (
        // The empty state is absolutely placed: keep it inside the body so it can't cover the
        // worktree banner or the review bar above it.
        <div className="fill" style={{ position: 'relative' }}>
          <div className="empty t3 sm">
            {sidebar === 'base' && !baseRef
              ? 'Pick a base branch.'
              : items.length === 0
                ? sidebar === 'base'
                  ? `No changes since ${baseRef}.`
                  : 'Nothing to show.'
                : loading
                  ? 'Loading…'
                  : 'Select a file to see its diff.'}
          </div>
        </div>
      );
    }
    return (
      <div className="fill review-diff">
        <div className="scroll">
          <DiffView
            file={file}
            layout={effView === 'split' ? 'split' : 'uni'}
            mode={sel.side === 'unstaged' ? 'unstaged' : sel.side === 'staged' ? 'staged' : 'none'}
            handlers={hunkHandlers(file.path)}
            leftLabel={sidebar === 'base' ? `${baseRef} · base` : sel.side === 'staged' ? 'HEAD' : 'index'}
            rightLabel={sel.side === 'staged' ? 'staged' : 'working tree'}
          />
        </div>
      </div>
    );
  })();

  return (
    <>
      {!narrow && (
        <aside className="panel side" style={{ width: 268, position: 'relative' }} data-testid="review-files">
          <div className="ph" style={{ gap: 6 }}>
            <span className="seg">
              <button
                type="button"
                className={sidebar === 'changes' ? 'on' : ''}
                onClick={() => setSidebar('changes')}
                data-testid="tab-changes"
              >
                Changes {changedCount}
              </button>
              <button
                type="button"
                className={sidebar === 'base' ? 'on' : ''}
                onClick={() => {
                  if (!baseRef) return sendReviewCmd('base');
                  setSidebar('base');
                  setSel(null);
                }}
                data-testid="tab-base"
                title={baseRef ? `Everything since ${baseRef}` : 'Choose a base branch'}
              >
                vs {baseRef ?? 'base'}
              </button>
            </span>
            <span className="sp" />
            <button
              type="button"
              className={`btn icon sm ghost${sidebar === 'files' ? ' on' : ''}`}
              title="All files"
              onClick={() => setSidebar(sidebar === 'files' ? 'changes' : 'files')}
              data-testid="tab-files"
            >
              <Icon name="folder" size="s" />
            </button>
            <button
              type="button"
              className="btn icon sm ghost"
              title="Choose base branch"
              ref={setBaseAnchor}
              onClick={() => setBaseOpen((o) => !o)}
              data-testid="base-btn"
            >
              <Icon name="branch" size="s" />
            </button>
            {baseOpen && (
              <BasePicker
                anchor={baseAnchor}
                current={branchName}
                chosen={baseRef}
                upstream={head?.upstream}
                onPick={chooseBase}
                onClose={() => setBaseOpen(false)}
              />
            )}
          </div>
          <div className="fill">
            <div className="scroll">
              <div className="list flist">
                {error && <div className="bad-t sm">{error.message}</div>}
                {sidebar === 'changes' && (
                  <>
                    {status.clean && (
                      <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
                        Working tree clean
                      </div>
                    )}
                    <ChangesList
                      status={status}
                      staged={staged.files}
                      unstaged={unstaged.files}
                      sel={sel}
                      onSelect={setSel}
                      onStage={(p) => void doStage(p)}
                      onUnstage={(p) => void doUnstage(p)}
                      onStageAll={() => void run('git.stage')}
                      onUnstageAll={() => void run('git.unstage')}
                    />
                  </>
                )}
                {sidebar === 'base' && baseRef && (
                  <BaseList base={baseRef} files={baseDiff.files} sel={sel} onSelect={setSel} />
                )}
                {sidebar === 'files' && <FileBrowser selected={browsePath} onOpen={setBrowsePath} />}
              </div>
            </div>
          </div>
          {sidebar === 'changes' && <CommitBar stagedCount={counts.staged} busy={busy} onCommit={commit} />}
        </aside>
      )}
      <section className="panel grow" style={{ position: 'relative' }} data-testid="review-tab">
        {repo.isWorktree && <WorktreeBanner repo={repo} />}
        {bar(titleNode, { view: sidebar === 'files' ? 'edit' : effView, extra: discardBtn })}
        {mainBody}
        {narrow && sidebar === 'changes' && !status.clean && (
          <CommitBar stagedCount={counts.staged} busy={busy} onCommit={commit} />
        )}
      </section>
      {modals}
    </>
  );
}
