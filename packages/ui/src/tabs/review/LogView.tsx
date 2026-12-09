// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import type { GitCommit, GitDiffFile } from '@aieditor/shared';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { DiffView } from './DiffView.tsx';
import { PromptModal } from './PromptModal.tsx';
import { useNarrow } from './useDiffSet.ts';
import type { useGit } from './useGit.ts';
import { baseName, relTime, stateClass, stateLetter } from './util.ts';

const PAGE = 100;

/** Read-only history plus commit detail (cr-log). No rebase or cherry-pick (D10). */
export function LogView({
  bar,
  headOid,
  run,
  onBack,
}: {
  bar: (title: ReactNode) => ReactNode;
  headOid: string | null | undefined;
  run: ReturnType<typeof useGit>;
  onBack: () => void;
}) {
  const { api, repo } = useApp();
  const compact = useNarrow(1080);
  const [scope, setScope] = useState<'branch' | 'all'>('branch');
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [more, setMore] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [files, setFiles] = useState<GitDiffFile[] | undefined>();
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [branchFrom, setBranchFrom] = useState<GitCommit | null>(null);
  const [error, setError] = useState<string | undefined>();

  const seq = useRef(0);
  const load = useCallback(
    async (skip: number) => {
      if (!repo) return;
      const mine = skip === 0 ? ++seq.current : seq.current;
      try {
        const page = await api.call('git.log', {
          repoId: repo.id,
          limit: PAGE,
          skip,
          ...(scope === 'all' ? { all: true } : {}),
        });
        if (mine !== seq.current) return; // a newer reload (scope or HEAD change) superseded this one
        setCommits((c) => (skip === 0 ? page : [...c, ...page]));
        setMore(page.length === PAGE);
        setError(undefined);
        if (skip === 0) setSel((s) => (s && page.some((c) => c.oid === s) ? s : (page[0]?.oid ?? null)));
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [api, repo, scope],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload on scope change and when HEAD moves
  useEffect(() => {
    void load(0);
  }, [load, headOid]);

  const commit = commits.find((c) => c.oid === sel);
  useEffect(() => {
    setFiles(undefined);
    setOpenFile(null);
    if (!sel || !repo) return;
    let live = true;
    api.call('git.diff', { repoId: repo.id, commit: sel }).then(
      (f) => live && setFiles(f),
      () => live && setFiles([]),
    );
    return () => {
      live = false;
    };
  }, [api, repo, sel]);

  const adds = files?.reduce((n, f) => n + f.additions, 0) ?? 0;
  const dels = files?.reduce((n, f) => n + f.deletions, 0) ?? 0;

  return (
    <>
      <section className="panel grow" data-testid="log-view">
        {bar(
          <>
            <button type="button" className="btn sm ghost" onClick={onBack} data-testid="log-back">
              <Icon name="cl" size="s" />
              Changes
            </button>
            <b>History</b>
            <span className="seg">
              <button
                type="button"
                className={scope === 'branch' ? 'on' : ''}
                onClick={() => setScope('branch')}
              >
                This branch
              </button>
              <button
                type="button"
                className={scope === 'all' ? 'on' : ''}
                onClick={() => setScope('all')}
                data-testid="log-all"
              >
                All branches
              </button>
            </span>
          </>,
        )}
        <div className="fill">
          <div className="scroll">
            <div className="list">
              {error && <div className="bad-t sm">{error}</div>}
              {!error && commits.length === 0 && (
                <div className="t3 sm" style={{ padding: 'var(--s3)' }}>
                  No commits yet.
                </div>
              )}
              {commits.map((c) => (
                <div
                  key={c.oid}
                  className={`frow${c.oid === sel ? ' on' : ''}`}
                  style={{ height: 44, gap: 'var(--s3)' }}
                  onClick={() => setSel(c.oid)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setSel(c.oid);
                    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      const rows = [
                        ...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                          '[data-testid=commit-row]',
                        ) ?? []),
                      ];
                      const n = rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)];
                      if (n) {
                        e.preventDefault();
                        n.focus();
                        n.click();
                      }
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  data-testid="commit-row"
                >
                  <span style={{ width: 14, display: 'flex', justifyContent: 'center' }}>
                    <span
                      className={c.parents.length > 1 ? 'dot idle' : 'dot'}
                      style={c.parents.length > 1 ? undefined : { background: 'var(--ac)' }}
                    />
                  </span>
                  <span className="nm" style={{ minWidth: 60 }}>
                    {c.oid === sel ? <b>{c.subject}</b> : c.subject}
                  </span>
                  {(compact ? c.refs.slice(0, 1) : c.refs).map((r) => (
                    <span
                      key={r}
                      className="chip mono"
                      title={r}
                      style={{ maxWidth: compact ? 110 : 220, overflow: 'hidden', textOverflow: 'ellipsis' }}
                    >
                      {r}
                    </span>
                  ))}
                  {compact && c.refs.length > 1 && (
                    <span className="t3 xs" title={c.refs.slice(1).join(', ')}>
                      +{c.refs.length - 1}
                    </span>
                  )}
                  <span
                    className="t3 xs"
                    style={{ width: compact ? 'auto' : 150, textAlign: 'right', flex: 'none' }}
                    title={`${c.author} · ${relTime(c.date)}`}
                  >
                    {compact ? relTime(c.date) : `${c.author} · ${relTime(c.date)}`}
                  </span>
                  <span className="mono t3 xs">{c.short}</span>
                </div>
              ))}
              {more && (
                <div className="row" style={{ justifyContent: 'center', padding: 'var(--s3)' }}>
                  <button type="button" className="btn sm" onClick={() => void load(commits.length)}>
                    Load more
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      <aside
        className="panel rail"
        style={{ width: 'clamp(240px, 28vw, 360px)' }}
        data-testid="commit-detail"
      >
        {commit ? (
          <>
            <div className="ph">
              <span className="mono b">{commit.short}</span>
              <span className="sp" />
              <button
                type="button"
                className="btn icon sm ghost"
                title="Copy hash"
                onClick={() => void navigator.clipboard?.writeText(commit.oid)}
              >
                <Icon name="copy" size="s" />
              </button>
            </div>
            <div className="fill">
              <div className="scroll">
                <div className="stack" style={{ padding: 'var(--s4)', gap: 'var(--s3)' }}>
                  <b style={{ overflowWrap: 'anywhere' }}>{commit.subject}</b>
                  {commit.body && (
                    <div className="t2 sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      {commit.body}
                    </div>
                  )}
                  <div className="t3 xs">
                    {commit.author} · {relTime(commit.date)} ago ·{' '}
                    {files ? `${files.length} file${files.length === 1 ? '' : 's'}` : '…'} ·{' '}
                    <span className="acc">+{adds}</span> <span className="bad-t">−{dels}</span>
                  </div>
                  <div className="stack" style={{ gap: 2 }}>
                    {files?.map((f) => (
                      <div key={f.path}>
                        <div
                          className={`frow${openFile === f.path ? ' on' : ''}`}
                          onClick={() => setOpenFile(openFile === f.path ? null : f.path)}
                          onKeyDown={(e) =>
                            e.key === 'Enter' && setOpenFile(openFile === f.path ? null : f.path)
                          }
                          role="button"
                          tabIndex={0}
                          title={f.path}
                        >
                          <span className={`gst ${stateClass(f.status)}`}>{stateLetter(f.status)}</span>
                          <span className="nm mono xs">{baseName(f.path)}</span>
                          <span className="n">
                            <span className="a">+{f.additions}</span>{' '}
                            <span className="d">−{f.deletions}</span>
                          </span>
                        </div>
                        {openFile === f.path && (
                          <div
                            style={{
                              border: '1px solid var(--line)',
                              borderRadius: 8,
                              overflow: 'auto',
                              margin: '4px 0 8px',
                            }}
                          >
                            <DiffView file={f} layout="uni" mode="none" handlers={{}} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setBranchFrom(commit)}
                      data-testid="branch-from-here"
                    >
                      <Icon name="branch" size="s" />
                      Branch from here…
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="empty t3 sm">Select a commit</div>
        )}
      </aside>
      {branchFrom && (
        <PromptModal
          title="New branch"
          label="Name"
          placeholder="feat/my-branch"
          confirm="Create & switch"
          onClose={() => setBranchFrom(null)}
          onSubmit={async (name) => {
            const c = branchFrom;
            setBranchFrom(null);
            await run('git.branch.create', { name, from: c.oid, checkout: true });
          }}
        />
      )}
    </>
  );
}
