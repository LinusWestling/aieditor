import type { BranchHead, GitBranch } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { usePopover } from '../../shell/usePopover.ts';
import { useApp } from '../../state/app.tsx';
import { GitToasts, pushToast } from './gitToast.tsx';
import { Modal } from './Modal.tsx';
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
  const [active, setActive] = useState(0);
  const [navigated, setNavigated] = useState(false);
  const [deleting, setDeleting] = useState<{ b: GitBranch; unmerged: boolean } | null>(null);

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
      setNavigated(false);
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
  const flat = useMemo(
    () => [...local, ...remote].filter((b) => !b.current && !(b.worktreePath && !b.remote)),
    [local, remote],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new filter starts at the first match
  useEffect(() => {
    setActive(0);
    setNavigated(false);
  }, [needle]);
  const current = head?.branch ?? null;
  const base = from ?? current ?? 'HEAD';
  const exists = branches.some((b) => b.name === q.trim());
  const canCreate = q.trim().length > 0 && !exists && !/[\s~^:?*[\\]/.test(q.trim()) && !q.startsWith('-');

  const checkout = async (name: string) => {
    pop.setOpen(false);
    await run('git.checkout', { ref: name });
  };
  const del = async (b: GitBranch, force: boolean) => {
    if (!repo) return;
    const r = await api.call('git.branch.delete', { repoId: repo.id, name: b.name, force });
    const out = `${r.stderr}\n${r.stdout}`;
    if (r.ok) {
      setDeleting(null);
      const oid = b.lastCommit?.oid;
      pushToast({
        ok: true,
        title: `Deleted ${b.name}`,
        output: oid ? `It pointed at ${oid.slice(0, 7)}.` : '',
        ...(oid
          ? {
              actions: [
                {
                  label: 'Undo',
                  icon: 'undo',
                  primary: true,
                  run: () => void run('git.branch.create', { name: b.name, from: oid, checkout: false }),
                },
              ],
            }
          : {}),
      });
      void load();
    } else if (!force && /not fully merged/i.test(out)) setDeleting({ b, unmerged: true });
    else {
      setDeleting(null);
      pushToast({ ok: false, title: `Could not delete ${b.name}`, command: r.command, output: out.trim() });
    }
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
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    setNavigated(true);
                    if (flat.length > 0)
                      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length);
                  } else if (e.key === 'Enter') {
                    const pick = flat[active];
                    if (pick && (needle || navigated)) void checkout(pick.name);
                    else if (canCreate && flat.length === 0) void create();
                  }
                }}
              />
            </label>
            <div style={{ overflow: 'auto', maxHeight: 340 }}>
              <div className="cap">Local</div>
              {local.map((b) => {
                const held = !!b.worktreePath && !b.current;
                const kb = (needle || navigated) && flat[active]?.name === b.name;
                return (
                  <div key={b.name} className="brow">
                    <button
                      type="button"
                      className={`it${b.current ? ' on' : ''}${held ? ' t3' : ''}${kb ? ' kb' : ''}`}
                      disabled={held}
                      onClick={() => !b.current && void checkout(b.name)}
                      data-testid="branch-item"
                      aria-current={b.current ? 'true' : undefined}
                    >
                      {b.current ? <Icon name="check" size="s" /> : <span style={{ width: 16 }} />}
                      <span className="mono sm ell">{b.name}</span>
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
                    {!b.current && !held && (
                      <button
                        type="button"
                        className="btn icon sm ghost hov"
                        title={`Delete ${b.name}…`}
                        aria-label={`Delete branch ${b.name}`}
                        data-testid="branch-delete"
                        onClick={() => setDeleting({ b, unmerged: false })}
                      >
                        <Icon name="trash" size="s" />
                      </button>
                    )}
                  </div>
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
                  className={`it${(needle || navigated) && flat[active]?.name === b.name ? ' kb' : ''}`}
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
      {deleting && (
        <Modal
          title={deleting.unmerged ? 'Delete an unmerged branch?' : `Delete ${deleting.b.name}?`}
          glyph="trash"
          danger
          width={460}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn danger fillb"
                data-testid="branch-delete-confirm"
                onClick={() => void del(deleting.b, deleting.unmerged)}
              >
                {deleting.unmerged ? 'Delete anyway' : 'Delete branch'}
              </button>
            </>
          }
        >
          <div className="mono sm">{deleting.b.name}</div>
          <div className="t2 sm">
            {deleting.unmerged
              ? `It has commits that are not in any other branch${deleting.b.lastCommit ? ` (latest: “${deleting.b.lastCommit.subject}”)` : ''}. They stay reachable only by their hash.`
              : 'Only the branch name goes away; its commits stay if another branch has them.'}
            {deleting.b.lastCommit && ' Undo is offered right after.'}
          </div>
        </Modal>
      )}
      <GitToasts />
    </>
  );
}
