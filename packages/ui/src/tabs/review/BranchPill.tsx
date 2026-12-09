import type { BranchHead, GitBranch } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import { useApp } from '../../state/app.tsx';
import { GitToasts } from './gitToast.tsx';
import { useGit } from './useGit.ts';
import { REVIEW_CMD, type ReviewCmd } from './util.ts';

/**
 * Branch pill in the top bar (cr-branch): switch to a local or remote branch, or create one from a base.
 * Says when uncommitted changes come along, and which branches a session's worktree holds. It also hosts
 * the git toast stack, so results show on every tab.
 */
export function BranchPill({ head }: { head: BranchHead | undefined }) {
  const { api, repo } = useApp();
  const pop = usePopover();
  const run = useGit();
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState<string | null>(null);
  const [dirtyCount, setDirtyCount] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!repo) return;
    const [b, s] = await Promise.all([
      api.call('git.branches', { repoId: repo.id }),
      api.call('git.status', { repoId: repo.id }),
    ]);
    setBranches(b);
    setDirtyCount(s.entries.length);
  }, [api, repo]);

  useEffect(() => {
    if (pop.open) {
      setQ('');
      setFrom(null);
      void load();
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [pop.open, load]);

  // "New branch…" from the ⋯ menu or the palette.
  useEffect(() => {
    const on = (e: Event) => {
      const cmd = (e as CustomEvent<ReviewCmd>).detail;
      if (cmd === 'new-branch' || cmd === 'branch') pop.setOpen(true);
    };
    window.addEventListener(REVIEW_CMD, on);
    return () => window.removeEventListener(REVIEW_CMD, on);
  }, [pop.setOpen]);

  const needle = q.trim().toLowerCase();
  const local = useMemo(
    () => branches.filter((b) => !b.remote && b.name.toLowerCase().includes(needle)),
    [branches, needle],
  );
  const remote = useMemo(
    () => branches.filter((b) => b.remote && b.name.toLowerCase().includes(needle)),
    [branches, needle],
  );
  const current = head?.branch ?? null;
  const base = from ?? current ?? 'HEAD';
  const exists = branches.some((b) => b.name === q.trim());
  const canCreate = q.trim().length > 0 && !exists && !/[\s~^:?*[\\]/.test(q.trim()) && !q.startsWith('-');

  const checkout = async (name: string) => {
    pop.setOpen(false);
    await run('git.checkout', { ref: name });
  };
  const create = async () => {
    pop.setOpen(false);
    await run('git.branch.create', {
      name: q.trim(),
      from: base === 'HEAD' ? undefined : base,
      checkout: true,
    });
  };

  return (
    <>
      <div ref={pop.ref} style={{ position: 'relative' }}>
        <button
          type="button"
          className="pill ghost mono desk"
          onClick={pop.toggle}
          data-testid="branch-pill"
          title="Switch or create a branch"
        >
          <Icon name="branch" size="s" />
          <span className="ell" style={{ maxWidth: 200 }}>
            {head?.branch ?? `detached ${head?.oid?.slice(0, 7) ?? ''}`}
          </span>
          {head && (head.ahead > 0 || head.behind > 0) && (
            <span className="t3">
              ↑{head.ahead} ↓{head.behind}
            </span>
          )}
        </button>
        {pop.open && (
          <div
            className="pop"
            style={{ left: 0, top: 38, width: 380, maxHeight: 520 }}
            data-testid="branch-picker"
          >
            <label className="in focus" style={{ margin: 2 }}>
              <Icon name="branch" size="s" />
              <input
                ref={input}
                className="mono"
                data-testid="branch-filter"
                placeholder="Find or name a branch…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canCreate && local.length === 0 && remote.length === 0)
                    void create();
                  else if (e.key === 'Enter' && local.length + remote.length === 1)
                    void checkout((local[0] ?? remote[0])?.name as string);
                }}
              />
            </label>
            <div style={{ overflow: 'auto', maxHeight: 340 }}>
              <div className="cap">Local</div>
              {local.map((b) => {
                const held = !!b.worktreePath && !b.current;
                return (
                  <button
                    type="button"
                    key={b.name}
                    className={`it${b.current ? ' on' : ''}${held ? ' t3' : ''}`}
                    disabled={held}
                    onClick={() => !b.current && void checkout(b.name)}
                    data-testid="branch-item"
                  >
                    {b.current ? <Icon name="check" size="s" /> : <span style={{ width: 16 }} />}
                    <span className="mono sm">{b.name}</span>
                    <span className="sp" />
                    {held ? (
                      <span className="xs">in use by a session</span>
                    ) : (
                      ((b.ahead ?? 0) > 0 || (b.behind ?? 0) > 0) && (
                        <span className="t3 xs">
                          {b.ahead ? `↑${b.ahead}` : ''} {b.behind ? `↓${b.behind}` : ''}
                        </span>
                      )
                    )}
                  </button>
                );
              })}
              {local.length === 0 && (
                <div className="t3 xs" style={{ padding: 'var(--s2)' }}>
                  No local branch matches
                </div>
              )}
              {remote.length > 0 && <div className="cap">Remote</div>}
              {remote.map((b) => (
                <button
                  type="button"
                  key={b.name}
                  className="it"
                  onClick={() => void checkout(b.name)}
                  data-testid="branch-item-remote"
                >
                  <span style={{ width: 16 }} />
                  <span className="mono sm">{b.name}</span>
                  <span className="sp" />
                  <span className="t3 xs">check out</span>
                </button>
              ))}
            </div>
            <hr className="d" />
            <div className="stack" style={{ padding: 'var(--s2)' }}>
              <div className="row sm">
                <Icon name="plus" size="s" />
                Create{' '}
                <span className="mono ell" style={{ maxWidth: 130 }}>
                  {q.trim() || 'a new branch'}
                </span>{' '}
                from
                <select
                  className="pill mono"
                  style={{ height: 24, fontSize: 11, maxWidth: 150 }}
                  value={base}
                  onChange={(e) => setFrom(e.target.value)}
                  data-testid="branch-from"
                >
                  {current && <option value={current}>{current}</option>}
                  {branches
                    .filter((b) => b.name !== current)
                    .map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="row">
                <span className="t3 xs">
                  {dirtyCount > 0
                    ? `${dirtyCount} uncommitted change${dirtyCount === 1 ? '' : 's'} come with you`
                    : 'Working tree is clean'}
                </span>
                <span className="sp" />
                <button
                  type="button"
                  className={`btn sm pri${canCreate ? '' : ' dis'}`}
                  disabled={!canCreate}
                  onClick={() => void create()}
                  data-testid="branch-create"
                >
                  Create &amp; switch
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <GitToasts />
    </>
  );
}
