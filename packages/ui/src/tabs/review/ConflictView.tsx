// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import type { ConflictFile, GitStatus } from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { CodeEditor } from './CodeEditor.tsx';
import { around, parseConflicts, takeBlock } from './conflict.ts';
import { pushToast } from './gitToast.tsx';
import { highlight } from './highlight.tsx';
import { useNarrow } from './useDiffSet.ts';
import type { useGit } from './useGit.ts';
import { baseName } from './util.ts';

function Snippet({
  lines,
  first,
  mark,
}: {
  lines: Array<{ text: string; hit: boolean }>;
  first: number;
  mark: '+' | '';
}) {
  return (
    <div className="code" data-testid="snippet">
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static snippet
        <div key={i} className={`ln ${l.hit ? 'add' : ''}`}>
          <i>{first + i}</i>
          <s>{l.hit ? mark : ''}</s>
          <span>{highlight(l.text)}</span>
        </div>
      ))}
    </div>
  );
}

function Col({
  title,
  acts,
  mid,
  place,
  children,
}: {
  title: React.ReactNode;
  acts?: React.ReactNode;
  mid?: boolean;
  /** Grid placement overrides (stacked layout on narrow windows). */
  place?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return (
    <div
      className="col"
      style={{
        background: mid ? 'var(--hover)' : undefined,
        borderRight: '1px solid var(--line)',
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        minHeight: 0,
        ...place,
      }}
    >
      <div className="ph" style={{ height: 40, padding: '0 var(--s3)' }}>
        {title}
        <span className="sp" />
        {acts}
      </div>
      <div className="fill">{children}</div>
    </div>
  );
}

const theirsName = (status: GitStatus): string =>
  /Merge (?:remote-tracking )?branch '([^']+)'/.exec(status.operation?.message ?? '')?.[1] ?? 'theirs';

/** 3-way conflict resolver: ours · editable result · theirs, base on demand. Abort is always one click (cr-conflict). */
export function ConflictView({
  status,
  run,
  onAskAgent,
}: {
  status: GitStatus;
  run: ReturnType<typeof useGit>;
  onAskAgent: (prompt: string) => void;
}) {
  const { api, repo } = useApp();
  const [files, setFiles] = useState<ConflictFile[] | undefined>();
  const [selPath, setSelPath] = useState<string | null>(null);
  const [result, setResult] = useState('');
  const [rev, setRev] = useState(0);
  const [cur, setCur] = useState(0);
  const [showBase, setShowBase] = useState(false);
  const [jump, setJump] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const stacked = useNarrow(1100);
  const sig = `${status.counts.conflicted}:${status.entries.map((e) => `${e.path}${e.index}${e.worktree}`).join('|')}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload when status changes
  useEffect(() => {
    if (!repo) return;
    api.call('git.conflicts', { repoId: repo.id }).then(setFiles, () => setFiles([]));
  }, [api, repo, sig]);

  const file = files?.find((f) => f.path === selPath);
  useEffect(() => {
    if (!files) return;
    if (!files.some((f) => f.path === selPath)) setSelPath(files[0]?.path ?? null);
  }, [files, selPath]);
  // Load the file's merged text once per selected path (edits to the result are kept while it stays selected).
  const loadedPath = file?.path;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only reset when the selected path changes
  useEffect(() => {
    if (!file) return;
    setResult(file.merged);
    setRev((r) => r + 1);
    setCur(0);
    const first = parseConflicts(file.merged)[0];
    setJump(first ? first.start + 1 : null);
  }, [loadedPath]);

  const blocks = useMemo(() => parseConflicts(result), [result]);
  const idx = Math.min(cur, Math.max(0, blocks.length - 1));
  const block = blocks[idx];
  const theirs = theirsName(status);
  const clean = status.entries.filter(
    (e) =>
      e.index !== 'conflicted' &&
      e.index !== 'untracked' &&
      e.index !== 'unmodified' &&
      e.index !== 'ignored',
  );
  const isMerge = status.operation?.kind === 'merge';
  const total = files?.length ?? 0;

  const apply = (next: string) => {
    setResult(next);
    setRev((r) => r + 1);
  };
  const take = (t: 'ours' | 'theirs' | 'both') => {
    if (!block) return;
    const next = takeBlock(result, idx, t);
    const rest = parseConflicts(next);
    const at = rest[Math.min(idx, rest.length - 1)];
    setJump(at ? at.start + 1 : null);
    apply(next);
  };
  const go = (d: number) => {
    if (blocks.length === 0) return;
    const n = (idx + d + blocks.length) % blocks.length;
    setCur(n);
    setJump((blocks[n]?.start ?? 0) + 1);
  };
  const resolve = async (content: string, remove = false) => {
    if (!file) return;
    setBusy(true);
    const r = await run('git.resolve', { path: file.path, content, ...(remove ? { remove: true } : {}) });
    setBusy(false);
    if (r?.ok) pushToast({ ok: true, title: `Resolved ${baseName(file.path)}`, output: '' });
  };
  const ask = () =>
    onAskAgent(
      `I'm merging ${theirs} into ${status.branch.branch ?? 'HEAD'} and ${total} file${total === 1 ? ' has' : 's have'} conflicts: ${files?.map((f) => f.path).join(', ')}. Please resolve them carefully and explain each choice.`,
    );

  const snippet = (side: 'ours' | 'theirs') => {
    if (!block) return null;
    const ctx = around(result, block);
    const lines = [
      ...ctx.before.map((text) => ({ text, hit: false })),
      ...block[side].map((text) => ({ text, hit: true })),
      ...ctx.after.map((text) => ({ text, hit: false })),
    ];
    return (
      <div className="scroll">
        <Snippet lines={lines} first={ctx.firstLine} mark="+" />
      </div>
    );
  };

  const nonText = file && file.kind !== 'both-modified' && file.kind !== 'both-added';
  const keepSide = file ? (file.ours !== null ? 'ours' : 'theirs') : 'ours';

  return (
    <>
      <aside className="panel side" style={{ width: 240 }} data-testid="conflict-sidebar">
        <div className="ph">
          <span className="cap ell">
            {isMerge ? `Merging ${theirs}` : `${status.operation?.kind ?? 'Conflicts'} in progress`}
          </span>
        </div>
        <div className="fill">
          <div className="scroll">
            <div className="list">
              <div className="grp">
                <span className="cap">Conflicts · {total}</span>
              </div>
              {files?.map((f) => (
                <div
                  key={f.path}
                  className={`frow${f.path === selPath ? ' on' : ''}`}
                  onClick={() => setSelPath(f.path)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelPath(f.path)}
                  role="button"
                  tabIndex={0}
                  title={f.path}
                  data-testid="conflict-row"
                >
                  <span className="dot err" />
                  <span className="nm">{baseName(f.path)}</span>
                  <span className="t3 xs">
                    {f.path === selPath
                      ? blocks.length
                        ? `${idx + 1} of ${blocks.length}`
                        : '✓'
                      : f.merged
                        ? `${parseConflicts(f.merged).length}`
                        : ''}
                  </span>
                </div>
              ))}
              <div className="grp">
                <span className="cap">Merged cleanly · {clean.length}</span>
              </div>
              {clean.map((e) => (
                <div key={e.path} className="frow" title={e.path}>
                  <span className="gst A">✓</span>
                  <span className="nm mono xs">{baseName(e.path)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="row" style={{ padding: 'var(--s3)', borderTop: '1px solid var(--line)' }}>
          {isMerge && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => void run('git.merge.abort')}
              data-testid="abort-merge"
            >
              Abort merge
            </button>
          )}
          <span className="sp" />
          <button
            type="button"
            data-testid="complete-merge"
            className={`btn sm pri${total === 0 && isMerge ? '' : ' dis'}`}
            disabled={!(total === 0 && isMerge)}
            title={
              isMerge
                ? total
                  ? 'Resolve every conflict first'
                  : 'Create the merge commit'
                : 'Finish this in a terminal'
            }
            onClick={() =>
              void run('git.commit', { message: status.operation?.message ?? `Merge ${theirs}` })
            }
          >
            Complete merge
          </button>
        </div>
      </aside>
      <section className="panel grow" data-testid="conflict-view">
        {!file ? (
          <div className="empty">
            <div className="glyph">
              <Icon name="check" />
            </div>
            <div className="xl">{files ? 'All conflicts are resolved' : 'Loading…'}</div>
            {files && <div className="t2 sm">Complete the merge from the left, or abort it.</div>}
          </div>
        ) : (
          <>
            <div className="ph">
              <span className="mono b ell">{file.path}</span>
              {!nonText && (
                <>
                  <span className="t3 xs">
                    {blocks.length ? `conflict ${idx + 1} of ${blocks.length}` : 'no conflicts left'}
                  </span>
                  <button
                    type="button"
                    className="btn icon sm ghost"
                    title="Previous conflict"
                    onClick={() => go(-1)}
                    data-testid="prev-conflict"
                  >
                    <Icon name="cl" size="s" />
                  </button>
                  <button
                    type="button"
                    className="btn icon sm ghost"
                    title="Next conflict"
                    onClick={() => go(1)}
                    data-testid="next-conflict"
                  >
                    <Icon name="cr" size="s" />
                  </button>
                </>
              )}
              <span className="sp" />
              {!nonText && (
                <button
                  type="button"
                  className={`btn sm ghost${showBase ? ' on' : ''}`}
                  onClick={() => setShowBase(!showBase)}
                  data-testid="show-base"
                >
                  {showBase ? 'Hide base' : 'Show base'}
                </button>
              )}
              <button type="button" className="btn sm ghost" onClick={ask}>
                <Icon name="agent" size="s" />
                Ask an agent…
              </button>
              {!nonText && (
                <button
                  type="button"
                  data-testid="mark-resolved"
                  className={`btn sm pri${blocks.length === 0 && !busy ? '' : ' dis'}`}
                  disabled={blocks.length > 0 || busy}
                  title={blocks.length ? 'Resolve every conflict in this file first' : 'Stage the result'}
                  onClick={() => void resolve(result)}
                >
                  <Icon name="check" size="s" />
                  Mark resolved
                </button>
              )}
            </div>
            {nonText ? (
              <div className="empty" data-testid="conflict-nontext">
                <div className="glyph">
                  <Icon name="warn" />
                </div>
                <div className="xl">
                  {file.kind === 'deleted-by-them' || file.kind === 'deleted-by-us'
                    ? `Modified on one side, deleted on the other`
                    : file.kind === 'both-deleted'
                      ? 'Deleted on both sides'
                      : 'Added on one side only'}
                </div>
                <div className="row" style={{ marginTop: 'var(--s2)' }}>
                  {file.kind !== 'both-deleted' && (
                    <button
                      type="button"
                      className="btn pri"
                      onClick={() => void resolve((keepSide === 'ours' ? file.ours : file.theirs) ?? '')}
                    >
                      Keep the file
                    </button>
                  )}
                  <button type="button" className="btn danger" onClick={() => void resolve('', true)}>
                    Delete the file
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  flex: 1,
                  display: 'grid',
                  gridTemplateColumns: stacked
                    ? `repeat(${showBase ? 3 : 2}, minmax(0, 1fr))`
                    : `${showBase ? '1fr ' : ''}1fr 1.15fr 1fr`,
                  gridTemplateRows: stacked ? 'minmax(120px, 34%) minmax(0, 1fr)' : undefined,
                  minHeight: 0,
                }}
              >
                {showBase && (
                  <Col title={<b className="sm">Base</b>}>
                    <div className="scroll">
                      <Snippet
                        lines={(block?.base ?? (file.base ?? '').split('\n')).map((text) => ({
                          text,
                          hit: false,
                        }))}
                        first={1}
                        mark=""
                      />
                    </div>
                  </Col>
                )}
                <Col
                  place={stacked ? { order: 1 } : undefined}
                  title={
                    <>
                      <b className="sm">Ours</b>
                      <span className="mono t3 xs ell">{status.branch.branch ?? 'HEAD'}</span>
                    </>
                  }
                  acts={
                    <button
                      type="button"
                      className="btn sm ghost"
                      onClick={() => take('ours')}
                      disabled={!block}
                      data-testid="take-ours"
                    >
                      Take <Icon name="cr" size="s" />
                    </button>
                  }
                >
                  {snippet('ours')}
                </Col>
                <Col
                  mid
                  place={
                    stacked
                      ? { order: 3, gridColumn: '1 / -1', borderTop: '1px solid var(--line)' }
                      : undefined
                  }
                  title={
                    <>
                      <b className="sm">Result</b>
                      <span className="chip ac" style={{ height: 18 }}>
                        editable
                      </span>
                    </>
                  }
                  acts={
                    <>
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() => take('both')}
                        disabled={!block}
                        data-testid="take-both"
                      >
                        Both
                      </button>
                      <button type="button" className="btn sm ghost" onClick={() => apply(file.merged)}>
                        Reset
                      </button>
                    </>
                  }
                >
                  <CodeEditor
                    docKey={`${file.path}:${rev}`}
                    value={result}
                    path={file.path}
                    scrollToLine={jump}
                    onChange={setResult}
                  />
                </Col>
                <Col
                  place={stacked ? { order: 2 } : undefined}
                  title={
                    <>
                      <b className="sm">Theirs</b>
                      <span className="mono t3 xs ell">{theirs}</span>
                    </>
                  }
                  acts={
                    <button
                      type="button"
                      className="btn sm ghost"
                      onClick={() => take('theirs')}
                      disabled={!block}
                      data-testid="take-theirs"
                    >
                      <Icon name="cl" size="s" /> Take
                    </button>
                  }
                >
                  {snippet('theirs')}
                </Col>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
