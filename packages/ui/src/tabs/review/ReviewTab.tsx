import { APP_NAME, type DiffHunk, type GitDiffFile, type GitStatus } from '@aieditor/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import { useApp } from '../../state/app.tsx';
import { useUnsaved } from '../../state/unsaved.ts';
import { BasePicker, defaultBase } from './BasePicker.tsx';
import { CommitBar, type CommitProgress } from './CommitBar.tsx';
import { ConflictView } from './ConflictView.tsx';
import { changedFiles, stagedPaths } from './changes.ts';
import { DiffView } from './DiffView.tsx';
import { DirPanel } from './DirPanel.tsx';
import { DiscardModal, type DiscardTarget } from './DiscardModal.tsx';
import { EditorPane } from './EditorPane.tsx';
import { EmptyState } from './EmptyState.tsx';
import { FileBrowser } from './FileBrowser.tsx';
import { BaseList, ChangesList, type Selection } from './FileList.tsx';
import { sendTreeCmd } from './FileTree.tsx';
import { pushToast } from './gitToast.tsx';
import { LogView } from './LogView.tsx';
import { MergeModal } from './MergeModal.tsx';
import { PromptModal } from './PromptModal.tsx';
import { ReviewBar, type View } from './ReviewBar.tsx';
import { ShortcutsModal } from './ShortcutsModal.tsx';
import { StashModal } from './StashModal.tsx';
import { treeOrder } from './tree.ts';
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
type Modal = null | 'stash' | 'merge' | 'keys' | 'newbranch' | { discard: DiscardTarget };

const VIEW_KEY = `${APP_NAME}.reviewView`;
const readView = (): View => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'uni' || v === 'edit' ? v : 'split';
  } catch {
    return 'split';
  }
};
const WRAP_KEY = `${APP_NAME}.reviewWrap`;
const readWrap = (): boolean => {
  try {
    return localStorage.getItem(WRAP_KEY) === '1';
  } catch {
    return false;
  }
};
const FILEVIEW_KEY = `${APP_NAME}.fileView`;
const readFileView = (): 'tree' | 'list' => {
  try {
    return localStorage.getItem(FILEVIEW_KEY) === 'list' ? 'list' : 'tree';
  } catch {
    return 'tree';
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
  const i = items.findIndex((x) => x.path === sel?.path);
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
              key={x.path}
              className={`it${x.path === sel?.path ? ' on' : ''}`}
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
  picker,
}: {
  status: GitStatus | undefined;
  error?: Error;
  reload: () => void;
  /** Folder workspace: which repository is reviewed, shown at the top of the file column. */
  picker?: ReactNode;
}) {
  const { api, repo, setTab, labelOf } = useApp();
  const run = useGit();
  // phone: the file tree collapses into a pill; compact: split view is replaced by unified (the tree stays).
  const narrow = useNarrow(700);
  const compact = useNarrow(1080);
  const [screen, setScreen] = useState<Screen>('review');
  const [sidebar, setSidebar] = useState<Sidebar>('changes');
  const [view, setViewState] = useState<View>(readView);
  const [wrap, setWrapState] = useState<boolean>(readWrap);
  const [filter, setFilter] = useState('');
  const [fileView, setFileViewState] = useState<'tree' | 'list'>(readFileView);
  const setFileView = (v: 'tree' | 'list') => {
    setFileViewState(v);
    try {
      localStorage.setItem(FILEVIEW_KEY, v);
    } catch {
      /* not remembered */
    }
  };
  const [sel, setSel] = useState<Selection | null>(null);
  // A request from another tab to open files on a side (see openInReview).
  const [want, setWant] = useState<ReviewOpen | null>(takeReviewOpen);
  const [browsePath, setBrowsePath] = useState<string | null>(null);
  const [baseRef, setBaseRef] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [commitProgress, setCommitProgress] = useState<CommitProgress | null>(null);
  const commitInFlight = useRef(false);
  const [bulk, setBulk] = useState<{ repoId: string; action: 'stage' | 'unstage' } | null>(null);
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
  const toggleWrap = () => {
    setWrapState((w) => {
      try {
        localStorage.setItem(WRAP_KEY, w ? '0' : '1');
      } catch {}
      return !w;
    });
  };
  const effView: View = compact && view === 'split' ? 'uni' : view;
  const head = status?.branch;
  const branchName = head?.branch ?? null;
  const repoId = repo?.id;
  const bulkAction = bulk?.repoId === repoId ? bulk?.action : undefined;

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

  const fq = sidebar === 'changes' ? filter.trim().toLowerCase() : '';
  const changes = useMemo(() => changedFiles(status?.entries ?? [], fq), [status?.entries, fq]);
  const changeByPath = useMemo(() => new Map(changes.map((item) => [item.path, item])), [changes]);
  // The order J/K walk: exactly the order the list shows (tree order, or flat A→Z).
  const items = useMemo(() => {
    if (sidebar === 'base') {
      const files = [...(baseDiff.files ?? [])];
      const ordered =
        fileView === 'tree' ? treeOrder(files) : files.sort((a, b) => a.path.localeCompare(b.path));
      return ordered.map((f) => ({
        path: f.path,
        side: 'base' as const,
        letter: stateLetter(f.status),
        cls: stateClass(f.status),
      }));
    }
    return fileView === 'tree' ? treeOrder(changes) : changes;
  }, [sidebar, baseDiff.files, changes, fileView]);

  // Keep a valid selection: same file on the other side after staging, else the first file.
  useEffect(() => {
    if (sidebar === 'files') return;
    if (items.length === 0) {
      if (sel) setSel(null);
      return;
    }
    if (sel && sidebar === 'changes' && sel.side !== 'base' && changeByPath.get(sel.path)?.[sel.side]) return;
    if (sel && sidebar === 'base' && sel.side === 'base' && items.some((x) => x.path === sel.path)) return;
    const sameFile = sel && items.find((x) => x.path === sel.path);
    const pick = sameFile ?? items[0];
    if (pick) setSel({ path: pick.path, side: pick.side });
  }, [items, sel, sidebar, changeByPath]);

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
    const files = want.paths.flatMap((p) => {
      const item = changeByPath.get(p);
      return item ? [item] : [];
    });
    const requested = want.side === 'staged' || want.side === 'unstaged' ? want.side : undefined;
    const match = requested && files.find((item) => item[requested]);
    if (match && requested) setSel({ path: match.path, side: requested });
    else if (files[0]) setSel({ path: files[0].path, side: files[0].side });
    setWant(null);
  }, [want, sidebar, items, changeByPath]);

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
  const stageAll = async (action: 'stage' | 'unstage') => {
    if (!repoId || bulkAction) return;
    const pending = { repoId, action };
    setBulk(pending);
    try {
      await run(action === 'stage' ? 'git.stage' : 'git.unstage');
    } finally {
      setBulk((current) => (current === pending ? null : current));
    }
  };
  const doFetch = () => act(() => run('git.fetch'));
  const doPull = () => act(() => run('git.pull'));
  const doPush = () => act(() => run('git.push', { setUpstream: !!head?.branch && !head.upstream }));
  const askAgent = (prompt: string) => {
    void navigator.clipboard?.writeText(prompt);
    setTab('agent');
    pushToast({ ok: true, title: 'Prompt copied: paste it into a new session', output: '' });
  };

  const commit = async (message: string, push: boolean): Promise<boolean> => {
    if (busy || bulkAction || commitInFlight.current) return false;
    commitInFlight.current = true;
    setCommitProgress({ push, phase: 'commit' });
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
      if (push) {
        setCommitProgress({ push, phase: 'push' });
        await run('git.push', { setUpstream: !r.status?.branch.upstream });
      }
      return true;
    } finally {
      commitInFlight.current = false;
      setCommitProgress(null);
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

  /**
   * Discard with undo: the file is read before git throws the change away, and the toast's Undo writes
   * it back. Text files only (binary or unreadable files can't be restored this way, so no Undo is offered).
   */
  const confirmDiscard = async (t: DiscardTarget) => {
    setModal(null);
    if (t.kind === 'all') {
      await run('git.discard', {}, { toast: true });
      return;
    }
    let before: string | null = null;
    try {
      const f = await api.call('fs.read', { repoId: repo?.id as string, path: t.path });
      before = f.binary ? null : f.content;
    } catch {
      before = null;
    }
    const snapshot = before;
    const params =
      t.kind === 'hunk' ? { hunks: [{ path: t.path, hunkIds: [t.hunkId] }] } : { paths: [t.path] };
    await run('git.discard', params, {
      toast: true,
      successActions: () =>
        snapshot === null
          ? []
          : [
              {
                label: 'Undo',
                icon: 'undo',
                primary: true,
                run: () =>
                  void api
                    .call('fs.write', { repoId: repo?.id as string, path: t.path, content: snapshot })
                    .then(() => {
                      setFsTick((n) => n + 1);
                      pushToast({ ok: true, title: `Restored ${baseName(t.path)}`, output: '' });
                    })
                    .catch((e: Error) =>
                      pushToast({ ok: false, title: 'Could not undo the discard', output: e.message }),
                    ),
              },
            ],
    });
  };

  /* --- keyboard: review without the mouse. Works whenever focus is not in a text field or dialog --- */
  const keys = useRef({
    items,
    sel,
    sidebar,
    screen,
    effView,
    compact,
    changeByPath,
    bulkAction,
    doStage,
    doUnstage,
  });
  keys.current = {
    items,
    sel,
    sidebar,
    screen,
    effView,
    compact,
    changeByPath,
    bulkAction,
    doStage,
    doUnstage,
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads live state through the ref
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || k.screen !== 'review') return;
      const t = e.target as HTMLElement | null;
      if (document.querySelector('.veil')) return;
      if (t?.closest('input,textarea,select,[contenteditable="true"],.cm-editor,.pop,.xterm,[role=dialog]')) {
        if (e.key === 'Escape' && t.matches('[data-testid=file-filter]')) {
          if ((t as HTMLInputElement).value) setFilter('');
          else t.blur();
        }
        if (e.key === 'Escape' && t.matches('[data-testid=commit-message]')) {
          t.blur();
          (
            document.querySelector('[data-testid=file-row][aria-current=true]') as HTMLElement | null
          )?.focus();
        }
        return;
      }
      const onButton = !!t?.closest('button,a,[role=tab]');
      const go = (delta: number) => {
        if (k.sidebar === 'files' || k.items.length === 0) return;
        const i = k.items.findIndex((x) => x.path === k.sel?.path);
        const n = k.items[Math.min(k.items.length - 1, Math.max(0, i < 0 ? 0 : i + delta))];
        if (n) setSel({ path: n.path, side: n.side });
      };
      const stageSel = () => {
        const cur = k.sel;
        if (!cur || cur.side === 'base' || k.sidebar !== 'changes' || k.bulkAction) return;
        const side = cur.side;
        const item = k.changeByPath.get(cur.path);
        if (!item?.[side]) return;
        const same = k.items.filter((x) => k.changeByPath.get(x.path)?.[side]);
        const i = same.findIndex((x) => x.path === cur.path);
        const next = same[i + 1] ?? same[i - 1];
        const operation = side === 'unstaged' ? k.doStage([cur.path]) : k.doUnstage(stagedPaths(item.entry));
        void operation.then((result) => {
          if (result?.ok && next)
            setSel((current) => (current?.path === cur.path ? { path: next.path, side } : current));
        });
      };
      const inFiles = !!t?.closest('.flist');
      const handled = (fn: () => void) => {
        fn();
        e.preventDefault();
      };
      switch (e.key) {
        case 'j':
          return handled(() => go(1));
        case 'k':
          return handled(() => go(-1));
        case 'ArrowDown':
          if (inFiles || t === document.body) return handled(() => go(1));
          return;
        case 'ArrowUp':
          if (inFiles || t === document.body) return handled(() => go(-1));
          return;
        case 's':
          return handled(() => stageSel());
        case ' ':
          if (inFiles && !onButton) return handled(() => stageSel());
          return;
        case 'c': {
          const box = document.querySelector<HTMLElement>('[data-testid=commit-message]');
          if (box) return handled(() => box.focus());
          return;
        }
        case 'w':
          return handled(() => toggleWrap());
        case 'v':
          if (!k.compact && k.sidebar !== 'files')
            return handled(() => setView(k.effView === 'split' ? 'uni' : 'split'));
          return;
        case 'e':
          return handled(() => setView(k.effView === 'edit' ? 'uni' : 'edit'));
        case ']':
        case '[': {
          const btns = [...document.querySelectorAll<HTMLElement>('.review-diff [data-hunk-primary]')];
          if (btns.length === 0) return;
          const i = btns.indexOf(document.activeElement as HTMLElement);
          const n = btns[(i + (e.key === ']' ? 1 : -1) + btns.length) % btns.length] as HTMLElement;
          n.focus();
          n.scrollIntoView({ block: 'nearest' });
          return e.preventDefault();
        }
        case '/': {
          const f = document.querySelector<HTMLInputElement>('[data-testid=file-filter]');
          if (!f) return;
          return handled(() => f.focus());
        }
        case '?':
          return handled(() => setModal('keys'));
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  // Keep the selected file in view when the selection moves to a different path.
  const selectedPath = sel?.path;
  useEffect(() => {
    if (selectedPath)
      document
        .querySelector('[data-testid=file-row][aria-current=true]')
        ?.scrollIntoView({ block: 'nearest' });
  }, [selectedPath]);

  /* --- commands from the ⋯ menu, branch pill, toasts and the palette --- */
  useEffect(() => {
    const on = (e: Event) => {
      const cmd = (e as CustomEvent<ReviewCmd>).detail;
      if (cmd === 'log') setScreen('log');
      else if (cmd === 'changes') {
        setScreen('review');
        setSidebar('changes');
      } else if (cmd === 'keys') setModal('keys');
      else if (cmd === 'stash') setModal('stash');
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

  const bar = (
    title: React.ReactNode,
    o: { view?: View | undefined; extra?: React.ReactNode; wrapBar?: boolean } = {},
  ) => (
    <ReviewBar
      title={title}
      view={o.view}
      onView={(v) => {
        setView(v);
        if (sidebar === 'files') setSidebar('changes');
      }}
      wrap={wrap}
      onWrap={toggleWrap}
      narrow={compact}
      status={status}
      busy={busy}
      onFetch={() => void doFetch()}
      onPull={() => void doPull()}
      wrapBar={o.wrapBar ?? false}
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
      {modal === 'keys' && <ShortcutsModal onClose={() => setModal(null)} />}
      {modal === 'newbranch' && (
        <PromptModal
          title="New branch from here"
          label="Name"
          placeholder="feat/my-branch"
          confirm="Create & switch"
          onClose={() => setModal(null)}
          onSubmit={async (name) => {
            setModal(null);
            await run('git.branch.create', { name, checkout: true });
          }}
        />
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
        <LogView
          bar={(t) => bar(t, { wrapBar: true })}
          headOid={head?.oid}
          run={run}
          onBack={() => setScreen('review')}
        />
        {modals}
      </>
    );
  }

  const counts = status.counts;
  const changedCount = status.entries.length;
  const editing = effView === 'edit' || sidebar === 'files';
  const editPath = sidebar === 'files' ? browsePath : sel?.path;
  const editable = editPath && !(file?.status === 'deleted' && sidebar !== 'files');

  const selectedChange = sel && sidebar === 'changes' ? changeByPath.get(sel.path) : undefined;
  const titleNode = (
    <>
      {narrow && sidebar !== 'files' && items.length > 0 ? (
        <FilePill items={items} sel={sel} onSelect={setSel} />
      ) : (
        <span className="mono b ell" data-testid="file-title">
          {picker && repo && (editPath ?? sel?.path) ? `${labelOf(repo)} · ` : ''}
          {editPath ?? sel?.path ?? (sidebar === 'files' ? 'Pick a file to edit' : 'No file selected')}
        </span>
      )}
      {sel && !editing && selectedChange?.staged && selectedChange.unstaged && (
        <fieldset className="seg review-sides" aria-label="Diff side">
          {(['unstaged', 'staged'] as const).map((side) => (
            <button
              type="button"
              key={side}
              className={sel.side === side ? 'on' : ''}
              aria-pressed={sel.side === side}
              onClick={() => setSel({ path: sel.path, side })}
            >
              {side === 'staged' ? 'Staged' : 'Unstaged'}
            </button>
          ))}
        </fieldset>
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
    if (sel?.path.endsWith('/') && sel.side !== 'base') {
      return (
        <div className="fill" style={{ position: 'relative' }}>
          <DirPanel
            key={sel.path}
            path={sel.path}
            nestedRepo={!!status.entries.find((e) => e.path === sel.path)?.nestedRepo}
            onChanged={() => setFsTick((t) => t + 1)}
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
            wrap={wrap}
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
        <aside
          className="panel side"
          style={{ width: 'clamp(232px, 27vw, 268px)', position: 'relative' }}
          data-testid="review-files"
        >
          {picker}
          <div
            className="ph"
            style={{ gap: 6, flexWrap: 'wrap', height: 'auto', minHeight: 48, paddingBlock: 6 }}
          >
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
                disabled={!head?.oid}
                title={
                  !head?.oid
                    ? 'No commits yet: nothing to compare against'
                    : baseRef
                      ? `Everything since ${baseRef}`
                      : 'Choose a base branch'
                }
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
                {(sidebar === 'files' ||
                  (sidebar === 'changes' && changedCount > 0) ||
                  sidebar === 'base') && (
                  <div className="ftoolbar" data-testid="tree-toolbar">
                    {sidebar !== 'files' && (
                      <span className="seg">
                        <button
                          type="button"
                          className={fileView === 'tree' ? 'on' : ''}
                          onClick={() => setFileView('tree')}
                          title="Folders as a tree"
                          data-testid="view-tree"
                        >
                          Tree
                        </button>
                        <button
                          type="button"
                          className={fileView === 'list' ? 'on' : ''}
                          onClick={() => setFileView('list')}
                          title="Flat list"
                          data-testid="view-list"
                        >
                          List
                        </button>
                      </span>
                    )}
                    <span className="sp" />
                    {(sidebar === 'files' || fileView === 'tree') && (
                      <>
                        {sidebar !== 'files' && (
                          <button
                            type="button"
                            className="btn icon sm ghost"
                            title="Expand all folders"
                            aria-label="Expand all folders"
                            onClick={() => sendTreeCmd('expand')}
                            data-testid="expand-all"
                          >
                            <Icon name="expandall" size="s" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn icon sm ghost"
                          title="Collapse all folders"
                          aria-label="Collapse all folders"
                          onClick={() => sendTreeCmd('collapse')}
                          data-testid="collapse-all"
                        >
                          <Icon name="collapseall" size="s" />
                        </button>
                      </>
                    )}
                  </div>
                )}
                {sidebar === 'changes' && (
                  <>
                    {status.clean && (
                      <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
                        Working tree clean
                      </div>
                    )}
                    {(changedCount >= 5 || filter) && (
                      <input
                        className="ffilter"
                        data-testid="file-filter"
                        placeholder="Filter files  /"
                        aria-label="Filter changed files"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowDown' || e.key === 'Enter') {
                            e.preventDefault();
                            (
                              document.querySelector(
                                '[data-tree-row],[data-testid=file-row]',
                              ) as HTMLElement | null
                            )?.focus();
                          }
                        }}
                      />
                    )}
                    {fq && items.length === 0 && (
                      <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
                        No changed file matches “{filter.trim()}”.
                      </div>
                    )}
                    <ChangesList
                      tree={fileView === 'tree'}
                      filter={fq}
                      items={changes}
                      counts={counts}
                      bulk={bulkAction}
                      staged={staged.files}
                      unstaged={unstaged.files}
                      sel={sel}
                      onSelect={setSel}
                      onStage={(p) => void doStage(p)}
                      onUnstage={(p) => void doUnstage(p)}
                      onBulk={(action) => void stageAll(action)}
                    />
                  </>
                )}
                {sidebar === 'base' && baseRef && (
                  <BaseList
                    tree={fileView === 'tree'}
                    filter={fq}
                    base={baseRef}
                    files={baseDiff.files}
                    sel={sel}
                    onSelect={setSel}
                  />
                )}
                {sidebar === 'files' && <FileBrowser selected={browsePath} onOpen={setBrowsePath} />}
              </div>
            </div>
          </div>
          {sidebar === 'changes' && (
            <CommitBar
              stagedCount={counts.staged}
              busy={busy || !!bulkAction}
              progress={commitProgress}
              onCommit={commit}
            />
          )}
        </aside>
      )}
      <section className="panel grow" style={{ position: 'relative' }} data-testid="review-tab">
        {repo.isWorktree && <WorktreeBanner repo={repo} />}
        {status.branch.branch === null && (
          <div className="banner warn" data-testid="detached-banner">
            <Icon name="warn" size="s" />
            <span className="ell">
              Detached HEAD{head?.oid ? ` at ${head.oid.slice(0, 7)}` : ''}: commits made here belong to no
              branch.
            </span>
            <span className="sp" />
            <button type="button" className="btn sm" onClick={() => setModal('newbranch')}>
              Create branch…
            </button>
          </div>
        )}
        {bar(titleNode, { view: sidebar === 'files' ? 'edit' : effView, extra: discardBtn })}
        {mainBody}
        {narrow && sidebar === 'changes' && (!status.clean || commitProgress) && (
          <CommitBar
            stagedCount={counts.staged}
            busy={busy || !!bulkAction}
            progress={commitProgress}
            onCommit={commit}
          />
        )}
      </section>
      {modals}
    </>
  );
}
