// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import type { GitDiffFile, GitStatus, GitStatusEntry } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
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
}: {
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
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
      role="button"
      tabIndex={0}
      title={title}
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
      <span className="nm mono">{name}</span>
      <Counts f={diff} />
    </div>
  );
}

function Group({
  label,
  entries,
  actionLabel,
  onAction,
}: {
  label: string;
  entries: Array<{ path: string; el: (dirHeading: boolean) => React.ReactNode }>;
  actionLabel?: string;
  onAction?: () => void;
}) {
  let last: string | null = null;
  return (
    <>
      <div className="grp">
        <span className="cap">
          {label} · {entries.length}
        </span>
        <span className="sp" />
        {actionLabel && (
          <button type="button" className="btn sm ghost hov" style={{ height: 20 }} onClick={onAction}>
            {actionLabel}
          </button>
        )}
      </div>
      {entries.map((e) => {
        const d = dirName(e.path);
        const heading = d !== last;
        last = d;
        return (
          <div key={e.path} className="stack" style={{ gap: 0 }}>
            {heading && (
              <div className="dirh">
                <Icon name="folder" size="s" />
                {d === '.' ? 'root' : d}
              </div>
            )}
            {e.el(heading)}
          </div>
        );
      })}
    </>
  );
}

/** The changed-files list: Staged / Changes groups with per-file stage checkboxes (cr-diff). */
export function ChangesList({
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
  const paths = (e: GitStatusEntry) => (e.origPath ? [e.path, e.origPath] : [e.path]);
  return (
    <>
      {stg.length > 0 && (
        <Group
          label="Staged"
          actionLabel="Unstage all"
          onAction={onUnstageAll}
          entries={stg.map((e) => ({
            path: e.path,
            el: () => (
              <Row
                path={e.path}
                side="staged"
                name={baseName(e.path)}
                letter={stateLetter(e.index)}
                cls={stateClass(e.index)}
                diff={sd.get(e.path)}
                on={sel?.path === e.path && sel.side === 'staged'}
                check
                title={e.origPath ? `${e.origPath} → ${e.path}` : e.path}
                onSelect={() => onSelect({ path: e.path, side: 'staged' })}
                onToggle={() => onUnstage(paths(e))}
              />
            ),
          }))}
        />
      )}
      {uns.length > 0 && (
        <Group
          label="Changes"
          actionLabel="Stage all"
          onAction={onStageAll}
          entries={uns.map((e) => {
            const st = e.index === 'untracked' ? 'untracked' : e.worktree;
            return {
              path: e.path,
              el: () => (
                <Row
                  path={e.path}
                  side="unstaged"
                  name={baseName(e.path)}
                  letter={stateLetter(st)}
                  cls={stateClass(st)}
                  diff={ud.get(e.path)}
                  on={sel?.path === e.path && sel.side === 'unstaged'}
                  check={false}
                  title={e.path}
                  onSelect={() => onSelect({ path: e.path, side: 'unstaged' })}
                  onToggle={() => onStage([e.path])}
                />
              ),
            };
          })}
        />
      )}
    </>
  );
}

/** "Changed since <base>" (cr-vsbase): read-only list, no staging. */
export function BaseList({
  base,
  files,
  sel,
  onSelect,
}: {
  base: string;
  files: GitDiffFile[] | undefined;
  sel: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const sorted = [...(files ?? [])].sort((a, b) => a.path.localeCompare(b.path));
  return (
    <Group
      label={`Changed since ${base}`}
      entries={sorted.map((f) => ({
        path: f.path,
        el: () => (
          <Row
            path={f.path}
            side="base"
            name={baseName(f.path)}
            letter={stateLetter(f.status)}
            cls={stateClass(f.status)}
            diff={f}
            on={sel?.path === f.path && sel.side === 'base'}
            title={f.path}
            onSelect={() => onSelect({ path: f.path, side: 'base' })}
          />
        ),
      }))}
    />
  );
}
