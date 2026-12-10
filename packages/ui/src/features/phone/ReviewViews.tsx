import type { GitDiffFile, GitOpResult, GitStatus } from '@aieditor/shared';
import { useEffect, useMemo } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { IconButton } from '../../design/controls.tsx';
import { Icon } from '../../design/Icon.tsx';
import { Empty } from '../../design/layout.tsx';
import { DiffView } from '../../domains/git/DiffView.tsx';
import { baseName } from '../../domains/git/logic.ts';
import { useApp } from '../../state/app.tsx';
import { BackButton } from './PhoneHeader.tsx';
import type { PhoneNav } from './PhoneMain.tsx';
import { branchLine, dirOf, entryState, keyLine, LETTER, newSha, staged } from './review.ts';

/**
 * All changes vs HEAD with counts (list + prev/next order). A diff against a base leaves out
 * untracked files, so their counts come from the working-tree diff, fetched only when there are any.
 */
function useHeadDiff(status?: GitStatus): GitDiffFile[] {
  const { repo } = useApp();
  const anyNew = !!status?.entries.some((e) => e.worktree === 'untracked');
  const rpc = useRpc('git.diff', repo ? { repoId: repo.id, base: 'HEAD', contextLines: 3 } : null);
  const wt = useRpc('git.diff', repo && anyNew ? { repoId: repo.id, contextLines: 0 } : null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch when the status changes
  useEffect(() => {
    rpc.reload();
    if (anyNew) wt.reload();
  }, [status?.at]);
  return useMemo(() => {
    const head = rpc.data ?? [];
    const seen = new Set(head.map((d) => d.path));
    const added = (wt.data ?? []).filter((d) => d.status === 'untracked' && !seen.has(d.path));
    return [...head, ...added];
  }, [rpc.data, wt.data]);
}

/* ---------------- ph-diff, ph-pushed, ph-push-err ---------------- */

export function ChangesPage({
  status,
  nav,
  result,
  onDismiss,
}: {
  status?: GitStatus;
  nav: PhoneNav;
  result: GitOpResult | null;
  onDismiss: () => void;
}) {
  const diffs = useHeadDiff(status);
  const entries = status?.entries.filter((e) => e.worktree !== 'ignored') ?? [];
  const counts = useMemo(() => new Map(diffs.map((d) => [d.path, d])), [diffs]);
  const rejected = result && !result.ok;
  return (
    <>
      <div className="phd">
        <div className="grow">
          <div className="ttl">Changes</div>
          <div className="t3 xs mono ell">{branchLine(status)}</div>
        </div>
        {nav.me}
      </div>
      <div className="pbody">
        <div className="pscroll pfiles" data-testid="ph-diff">
          {entries.map((e) => {
            const d = counts.get(e.path);
            const st = entryState(e);
            return (
              <button
                type="button"
                key={e.path}
                className="prow pfile-row"
                onClick={() => nav.diffFile(e.path)}
              >
                <span className={`gst ${LETTER[st] ?? ''}`}>{LETTER[st] ?? '·'}</span>
                <div className="min0">
                  <div className="tt ell mono pfile-name">{baseName(e.path)}</div>
                  <div className="st">
                    {dirOf(e.path)}
                    {staged(e) ? ' · staged on desktop' : ''}
                  </div>
                </div>
                <span className="mono xs">
                  {d && (
                    <>
                      <span className="acc">+{d.additions}</span>{' '}
                      <span className="bad-t">−{d.deletions}</span>
                    </>
                  )}
                </span>
                <Icon name="cr" size="s" />
              </button>
            );
          })}
          {status && !entries.length && (
            <Empty>
              No changes. {status.branch.ahead ? `${status.branch.ahead} commit(s) not pushed yet.` : ''}
            </Empty>
          )}
        </div>
        {result &&
          (rejected ? (
            <div className="toast bad ptoast" data-testid="ph-push-err">
              <div className="h">
                <span className="dot err" />
                <b className="sm">
                  {/rejected|fetch first|non-fast-forward/i.test(result.stderr)
                    ? 'Push rejected: remote has new commits'
                    : 'Push failed'}
                </b>
                <span className="sp" />
                <IconButton icon="x" label="Dismiss" size="s" ghost onClick={onDismiss} />
              </div>
              <div className="out">
                <em>{keyLine(result)}</em>
              </div>
              <div className="ft">
                <button
                  type="button"
                  className="btn sm pri"
                  onClick={() =>
                    nav.newSession('Pull origin into this branch, resolve any conflicts, then push.')
                  }
                >
                  Ask an agent to pull
                </button>
                <button type="button" className="btn sm ghost" onClick={onDismiss}>
                  Do it on desktop
                </button>
              </div>
            </div>
          ) : (
            <div className="toast ptoast" data-testid="ph-pushed">
              <div className="h">
                <span className="ck">
                  <span className="ic ok">
                    <Icon name="check" size="s" />
                  </span>
                </span>
                <b className="sm">
                  {/push/.test(result.command)
                    ? `Pushed${newSha(result) ? ` ${newSha(result)}` : ''}`
                    : 'Committed'}
                </b>
                <span className="sp" />
                <IconButton icon="x" label="Dismiss" size="s" ghost onClick={onDismiss} />
              </div>
              <div className="out">{keyLine(result)}</div>
            </div>
          ))}
      </div>
      {entries.length > 0 && (
        <div className="pfoot">
          <button type="button" className="btn pri lg block" onClick={nav.commit}>
            <Icon name="commit" size="s" />
            Commit &amp; push…
          </button>
        </div>
      )}
    </>
  );
}

/* ---------------- ph-diff-file ---------------- */

export function FileDiffPage({ path, status, nav }: { path: string; status?: GitStatus; nav: PhoneNav }) {
  const { repo } = useApp();
  const order = status?.entries.map((e) => e.path) ?? [path];
  const i = Math.max(0, order.indexOf(path));
  const entry = status?.entries.find((e) => e.path === path);
  const untracked = entry?.worktree === 'untracked';
  const rpc = useRpc(
    'git.diff',
    repo ? { repoId: repo.id, path, ...(untracked ? {} : { base: 'HEAD' }) } : null,
  );
  const file = rpc.data?.[0];
  return (
    <>
      <div className="phd">
        <BackButton onBack={nav.back} />
        <div className="grow">
          <div className="ttl mono pmd">{baseName(path)}</div>
          <div className="t3 xs">
            {dirOf(path)}
            {file && (
              <>
                {' '}
                · <span className="acc">+{file.additions}</span>{' '}
                <span className="bad-t">−{file.deletions}</span>
              </>
            )}{' '}
            · {i + 1} of {order.length}
          </div>
        </div>
      </div>
      <div className="pbody">
        <div className="pscroll pdiff" data-testid="ph-diff-file">
          {file ? (
            <DiffView file={file} layout="uni" mode="none" handlers={{}} />
          ) : (
            <Empty>{rpc.loading ? 'Loading…' : 'No changes in this file.'}</Empty>
          )}
        </div>
      </div>
      <div className="row pfoot s">
        <button
          type="button"
          className="btn"
          disabled={i === 0}
          onClick={() => nav.diffFile(order[i - 1] as string, true)}
        >
          <Icon name="cl" size="s" />
          Prev
        </button>
        <span className="sp" />
        <button
          type="button"
          className="btn"
          disabled={i >= order.length - 1}
          onClick={() => nav.diffFile(order[i + 1] as string, true)}
        >
          Next
          <Icon name="cr" size="s" />
        </button>
      </div>
    </>
  );
}
