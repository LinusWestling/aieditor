// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import type { GitDiffFile, GitStatus, GitStatusEntry } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
import { FileTree, indent } from './FileTree.tsx';
import { baseName, dirName, stateClass, stateLetter } from './util.ts';

export type Side = 'staged' | 'unstaged' | 'base';
export interface Selection {
  path: string;
  side: Side;
}

const NOT_CHANGED = new Set(['unmodified', 'untracked', 'conflicted', 'ignored']);

export const stagedEntries = (s: GitStatus): GitStatusEntry[] =>
  s.entries.filter((e) => !NOT_CHANGED.has(e.index));
export const unstagedEntries = (s: GitStatus): GitStatusEntry[] =>
  s.entries.filter(
    (e) => e.index === 'untracked' || (!NOT_CHANGED.has(e.worktree) && e.index !== 'conflicted'),
  );

function Counts({ f }: { f: GitDiffFile | undefined }) {
  if (!f) return <span className="n" />;
  if (f.binary) return <span className="n">bin</span>;
  return (
    <span className="n">
      <span className="a">{f.additions ? `+${f.additions}` : ''}</span>{' '}
      <span className="d">{f.deletions ? `−${f.deletions}` : ''}</span>
    </span>
  );
}

function Row({
  path,
  side,
  name,
  letter,
  cls,
  diff,
  on,
  check,
  onSelect,
  onToggle,
  title,
  tree,
}: {
  tree?: { depth: number; parent: string | null; tab: boolean } | undefined;
  path: string;
  side: Side;
  name: string;
  letter: string;
  cls: string;
  diff: GitDiffFile | undefined;
  on: boolean;
  check?: boolean | undefined;
  onSelect: () => void;
  onToggle?: (() => void) | undefined;
  title: string;
}) {
  return (
    <div
      className={`frow${on ? ' on' : ''}`}
      onClick={onSelect}
      onKeyDown={tree ? undefined : (e) => e.key === 'Enter' && onSelect()}
      role={tree ? 'treeitem' : 'button'}
      tabIndex={tree ? (tree.tab ? 0 : -1) : 0}
      style={tree ? { paddingLeft: indent(tree.depth) } : undefined}
      title={title}
      data-tree-row={tree ? '' : undefined}
      data-tree-kind={tree ? 'file' : undefined}
      data-tree-id={tree ? path : undefined}
      data-tree-parent={tree?.parent ?? undefined}
      data-testid="file-row"
      data-path={path}
      data-side={side}
      aria-current={on ? 'true' : undefined}
    >
      {check !== undefined && (
        <span
          role="checkbox"
          aria-checked={check}
          aria-label={check ? 'Unstage file' : 'Stage file'}
          tabIndex={-1}
          className={`chk ${check ? 'on' : 'hov'}`}
          title={check ? 'Unstage file (S)' : 'Stage file (S)'}
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.();
          }}
          onKeyDown={() => {}}
        />
      )}
      <span className={`gst ${cls}`}>{letter}</span>
      {name.endsWith('/') ? (
        <span className="nm mono dirnm">
          <Icon name="folder" size="s" />
          <span className="ell">{name}</span>
        </span>
      ) : (
        <span className="nm mono">{name}</span>
      )}
      <Counts f={diff} />
    </div>
  );
}

function Group({
  label,
  count,
  actionLabel,
  onAction,
  children,
}: {
  label: string;
  count: number;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="grp">
        <span className="cap">
          {label} · {count}
        </span>
        <span className="sp" />
        {actionLabel && (
          <button type="button" className="btn sm ghost" style={{ height: 20 }} onClick={onAction}>
            {actionLabel}
          </button>
        )}
      </div>
      {children}
    </>
  );
}

/** The flat view: files under a small heading per folder. */
function FlatRows<T extends { path: string }>({
  items,
  row,
}: {
  items: T[];
  row: (item: T) => React.ReactNode;
}) {
  let last: string | null = null;
  return (
    <>
      {items.map((it) => {
        const d = dirName(it.path);
        // Top-level entries need no "root" heading: only real folders get one.
        const heading = d !== last && d !== '.';
        last = d;
        return (
          <div key={it.path} className="stack" style={{ gap: 0 }}>
            {heading && (
              <div className="dirh">
                <Icon name="folder" size="s" />
                <span className="ell" title={d === '.' ? undefined : d}>
                  {d === '.' ? 'root' : d}
                </span>
              </div>
            )}
            {row(it)}
          </div>
        );
      })}
    </>
  );
}

interface ChangeItem {
  path: string;
  entry: GitStatusEntry;
  letter: string;
  cls: string;
}

const entryPaths = (e: GitStatusEntry) => (e.origPath ? [e.path, e.origPath] : [e.path]);

/**
 * The changed-files list: Staged / Changes groups with per-file stage checkboxes (cr-diff). As a
 * tree (default) folders fold, compact single-folder chains and roll up their changes; as a list
 * it is the flat, folder-headed view.
 */
export function ChangesList({
  tree = true,
  filter = '',
  status,
  staged,
  unstaged,
  sel,
  onSelect,
  onStage,
  onUnstage,
  onStageAll,
  onUnstageAll,
}: {
  tree?: boolean;
  filter?: string;
  status: GitStatus;
  staged: GitDiffFile[] | undefined;
  unstaged: GitDiffFile[] | undefined;
  sel: Selection | null;
  onSelect: (s: Selection) => void;
  onStage: (paths: string[]) => void;
  onUnstage: (paths: string[]) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
}) {
  const hit = (e: GitStatusEntry) => !filter || e.path.toLowerCase().includes(filter);
  const stg = stagedEntries(status)
    .filter(hit)
    .sort((a, b) => a.path.localeCompare(b.path));
  const uns = unstagedEntries(status)
    .filter(hit)
    .sort((a, b) => a.path.localeCompare(b.path));
  const sd = new Map(staged?.map((f) => [f.path, f]));
  const ud = new Map(unstaged?.map((f) => [f.path, f]));
  const stagedItems: ChangeItem[] = stg.map((e) => ({
    path: e.path,
    entry: e,
    letter: stateLetter(e.index),
    cls: stateClass(e.index),
  }));
  const unstagedItems: ChangeItem[] = uns.map((e) => {
    const st = e.index === 'untracked' ? 'untracked' : e.worktree;
    return { path: e.path, entry: e, letter: stateLetter(st), cls: stateClass(st) };
  });

  const stagedRow = (it: ChangeItem, t?: { depth: number; parent: string | null; tab: boolean }) => (
    <Row
      path={it.path}
      side="staged"
      name={baseName(it.path)}
      letter={it.letter}
      cls={it.cls}
      diff={sd.get(it.path)}
      on={sel?.path === it.path && sel.side === 'staged'}
      check
      title={it.entry.origPath ? `${it.entry.origPath} → ${it.path}` : it.path}
      tree={t}
      onSelect={() => onSelect({ path: it.path, side: 'staged' })}
      onToggle={() => onUnstage(entryPaths(it.entry))}
    />
  );
  const unstagedRow = (it: ChangeItem, t?: { depth: number; parent: string | null; tab: boolean }) => (
    <Row
      path={it.path}
      side="unstaged"
      name={baseName(it.path)}
      letter={it.letter}
      cls={it.cls}
      diff={ud.get(it.path)}
      on={sel?.path === it.path && sel.side === 'unstaged'}
      check={false}
      title={it.path.endsWith('/') ? `${it.path} (untracked directory or nested repository)` : it.path}
      tree={t}
      onSelect={() => onSelect({ path: it.path, side: 'unstaged' })}
      onToggle={() => onStage([it.path])}
    />
  );

  return (
    <>
      {stagedItems.length > 0 && (
        <Group label="Staged" actionLabel="Unstage all" onAction={onUnstageAll} count={stagedItems.length}>
          {tree ? (
            <FileTree
              scope="staged"
              items={stagedItems}
              cls={(i) => i.cls}
              selectedPath={sel?.side === 'staged' ? sel.path : null}
              forceOpen={!!filter}
              renderFile={(it, t) => stagedRow(it, t)}
              folderAction={{
                label: 'Unstage',
                title: 'Unstage folder',
                run: (files) => onUnstage(files.flatMap((f) => entryPaths(f.entry))),
              }}
            />
          ) : (
            <FlatRows items={stagedItems} row={(it) => stagedRow(it)} />
          )}
        </Group>
      )}
      {unstagedItems.length > 0 && (
        <Group label="Changes" actionLabel="Stage all" onAction={onStageAll} count={unstagedItems.length}>
          {tree ? (
            <FileTree
              scope="changes"
              items={unstagedItems}
              cls={(i) => i.cls}
              selectedPath={sel?.side === 'unstaged' ? sel.path : null}
              forceOpen={!!filter}
              renderFile={(it, t) => unstagedRow(it, t)}
              folderAction={{
                label: 'Stage',
                title: 'Stage folder',
                run: (files) => onStage(files.map((f) => f.path)),
              }}
            />
          ) : (
            <FlatRows items={unstagedItems} row={(it) => unstagedRow(it)} />
          )}
        </Group>
      )}
    </>
  );
}

/** "Changed since <base>" (cr-vsbase): read-only list, no staging. */
export function BaseList({
  tree = true,
  filter = '',
  base,
  files,
  sel,
  onSelect,
}: {
  tree?: boolean;
  filter?: string;
  base: string;
  files: GitDiffFile[] | undefined;
  sel: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const sorted = [...(files ?? [])]
    .filter((f) => !filter || f.path.toLowerCase().includes(filter))
    .sort((a, b) => a.path.localeCompare(b.path));
  const row = (f: GitDiffFile, t?: { depth: number; parent: string | null; tab: boolean }) => (
    <Row
      path={f.path}
      side="base"
      name={baseName(f.path)}
      letter={stateLetter(f.status)}
      cls={stateClass(f.status)}
      diff={f}
      on={sel?.path === f.path && sel.side === 'base'}
      title={f.path}
      tree={t}
      onSelect={() => onSelect({ path: f.path, side: 'base' })}
    />
  );
  return (
    <Group label={`Changed since ${base}`} count={sorted.length}>
      {tree ? (
        <FileTree
          scope="base"
          items={sorted}
          cls={(f) => stateClass(f.status)}
          selectedPath={sel?.side === 'base' ? sel.path : null}
          forceOpen={!!filter}
          renderFile={(f, t) => row(f, t)}
        />
      ) : (
        <FlatRows items={sorted} row={row} />
      )}
    </Group>
  );
}
