import type { GitDiffFile, GitOpResult, GitStatus, GitStatusEntry } from '@aieditor/shared';
import { useEffect, useMemo, useState } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { DiffView } from '../../tabs/review/DiffView.tsx';
import type { PhoneNav } from './PhoneMain.tsx';

const LETTER: Record<string, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};
const state = (e: GitStatusEntry) => (e.worktree !== 'unmodified' ? e.worktree : e.index);
/** The one line of git output worth showing: the ref update, or the rejection. */
function keyLine(r: GitOpResult): string {
  const lines = `${r.stderr}\n${r.stdout}`
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    lines.find((l) => l.startsWith('!') || l.startsWith('error:')) ??
    lines.find((l) => /\.\.|->/.test(l)) ??
    lines.slice(-2).join('\n')
  );
}
const newSha = (r: GitOpResult): string | null =>
  /\.\.([0-9a-f]{7,})/.exec(`${r.stderr}${r.stdout}`)?.[1] ?? null;
const staged = (e: GitStatusEntry) =>
  e.index !== 'unmodified' && e.index !== 'untracked' && e.index !== 'ignored';

export function branchLine(st?: GitStatus): string {
  if (!st) return '';
  const b = st.branch;
  const name = b.branch ?? `detached ${b.oid?.slice(0, 7) ?? ''}`;
  const sync = b.upstream
    ? b.ahead || b.behind
      ? `${b.ahead ? ` ↑${b.ahead}` : ''}${b.behind ? ` ↓${b.behind}` : ''}`
      : ' · in sync'
    : '';
  return `${name}${sync}`;
}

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
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="ttl">Changes</div>
          <div className="t3 xs mono ell">{branchLine(status)}</div>
        </div>
        {nav.me}
      </div>
      <div className="pbody">
        <div className="pscroll" style={{ padding: '0 var(--s1)' }} data-testid="ph-diff">
          {entries.map((e) => {
            const d = counts.get(e.path);
            const dir = e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : 'root';
            const st = state(e);
            return (
              <button
                type="button"
                key={e.path}
                className="prow"
                style={{ gridTemplateColumns: '16px 1fr auto 12px' }}
                onClick={() => nav.diffFile(e.path)}
              >
                <span className={`gst ${LETTER[st] ?? ''}`}>{LETTER[st] ?? '·'}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="tt ell mono" style={{ fontSize: 'var(--t-sm)' }}>
                    {e.path.split('/').pop()}
                  </div>
                  <div className="st">
                    {dir}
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
            <div className="empty t3 sm" style={{ padding: 'var(--s6)' }}>
              No changes. {status.branch.ahead ? `${status.branch.ahead} commit(s) not pushed yet.` : ''}
            </div>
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
                <button type="button" className="btn icon sm ghost" onClick={onDismiss} aria-label="Dismiss">
                  <Icon name="x" size="s" />
                </button>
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
                <button type="button" className="btn icon sm ghost" onClick={onDismiss} aria-label="Dismiss">
                  <Icon name="x" size="s" />
                </button>
              </div>
              <div className="out">{keyLine(result)}</div>
            </div>
          ))}
      </div>
      {entries.length > 0 && (
        <div style={{ padding: 'var(--s3) var(--s4)' }}>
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
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'root';
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="ttl mono" style={{ fontSize: 'var(--t-md)' }}>
            {path.split('/').pop()}
          </div>
          <div className="t3 xs">
            {dir}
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
            <div className="empty t3 sm">{rpc.loading ? 'Loading…' : 'No changes in this file.'}</div>
          )}
        </div>
      </div>
      <div className="row" style={{ padding: 'var(--s2) var(--s4)' }}>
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

/* ---------------- ph-commit ---------------- */

export function CommitPage({
  status,
  nav,
  onResult,
}: {
  status?: GitStatus;
  nav: PhoneNav;
  onResult: (r: GitOpResult) => void;
}) {
  const { api, repo, toast } = useApp();
  const stagedList = status?.entries.filter(staged) ?? [];
  const all = status?.entries.filter((e) => e.worktree !== 'ignored') ?? [];
  const [which, setWhich] = useState<'staged' | 'all'>(stagedList.length ? 'staged' : 'all');
  const [msg, setMsg] = useState('');
  const [push, setPush] = useState(true);
  const [busy, setBusy] = useState(false);
  const upstream = status?.branch.upstream;
  const names = (l: GitStatusEntry[]) =>
    l
      .slice(0, 3)
      .map((e) => e.path.split('/').pop())
      .join(', ') + (l.length > 3 ? '…' : '');
  const untracked = all.filter((e) => e.worktree === 'untracked').length;
  const tracked = all.length - untracked;

  const go = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const c = await api.call('git.commit', {
        repoId: repo.id,
        message: msg.trim(),
        ...(which === 'all' ? { all: true } : {}),
      });
      if (!c.ok || !push) {
        onResult(c);
        return nav.back();
      }
      const p = await api.call('git.push', { repoId: repo.id, ...(upstream ? {} : { setUpstream: true }) });
      onResult(p);
      nav.back();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="ttl grow">Commit &amp; push</div>
      </div>
      <div className="pbody">
        <div className="pscroll pad" data-testid="ph-commit">
          <button
            type="button"
            className={`opt${which === 'staged' ? ' on' : ''}`}
            disabled={!stagedList.length}
            onClick={() => setWhich('staged')}
          >
            <span className={`radio${which === 'staged' ? ' on' : ''}`} />
            <div>
              <b className="sm">What’s staged on desktop</b>
              <div className="t3 xs">
                {stagedList.length
                  ? `${stagedList.length} file${stagedList.length === 1 ? '' : 's'} · ${names(stagedList)}`
                  : 'Nothing staged'}
              </div>
            </div>
          </button>
          <button
            type="button"
            className={`opt${which === 'all' ? ' on' : ''}`}
            onClick={() => setWhich('all')}
          >
            <span className={`radio${which === 'all' ? ' on' : ''}`} />
            <div>
              <b className="sm">All changes to tracked files</b>
              <div className="t3 xs">
                {tracked} file{tracked === 1 ? '' : 's'}
                {untracked
                  ? ` · ${untracked} new file${untracked === 1 ? '' : 's'} stay out (add them on the desktop)`
                  : ''}
              </div>
            </div>
          </button>
          <label className="in ta" style={{ minHeight: 90, alignItems: 'flex-start' }}>
            <textarea
              value={msg}
              onChange={(e) => setMsg(e.target.value)}
              placeholder="Commit message"
              style={{ all: 'unset', width: '100%', minHeight: 80, whiteSpace: 'pre-wrap' }}
            />
          </label>
          <button
            type="button"
            className="row sm"
            style={{ all: 'unset', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}
            onClick={() => setPush(!push)}
          >
            <span className={`chk${push ? ' on' : ''}`} />
            Push to {upstream ?? `origin/${status?.branch.branch ?? ''}`}
          </button>
          <span className="sp" />
          <button type="button" className="btn pri lg block" disabled={!msg.trim() || busy} onClick={go}>
            {busy ? 'Working…' : push ? 'Commit & push' : 'Commit'}
          </button>
        </div>
      </div>
    </>
  );
}
