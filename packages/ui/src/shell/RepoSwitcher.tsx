import { useState } from 'react';
import { isNotImplemented, useRpc } from '../api/hooks.ts';
import { Icon } from '../design/Icon.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';

/** sh-switcher: repositories with status, plus the current repo's worktrees (worktrees: W4). */
export function RepoSwitcher({ onClose }: { onClose: () => void }) {
  const { api, repo, setRepo, toast } = useApp();
  const recent = useRpc('repo.recent', {});
  const worktrees = useRpc('worktree.list', repo ? { repoId: repo.id } : null);
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false);
  const isDesktop = api.role === 'desktop';

  const open = async (path: string) => {
    try {
      setRepo(await api.call('repo.open', { path }));
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const select = async (repoId: string) => {
    try {
      setRepo(await api.call('repo.get', { repoId }));
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const openFolder = async () => {
    if (desktop) {
      const p = await desktop.pickFolder();
      if (p) await open(p);
    } else setTyping(true);
  };

  const items = (recent.data ?? []).filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="pop" style={{ left: 0, top: 40, width: 400 }} data-testid="repo-switcher">
      <div className="in" style={{ margin: '2px 2px var(--s1)' }}>
        <Icon name="search" size="s" />
        {typing ? (
          <input
            key="path"
            // biome-ignore lint/a11y/noAutofocus: the field is the whole point of this state
            autoFocus
            placeholder="/path/to/repository"
            onKeyDown={(e) => e.key === 'Enter' && open(e.currentTarget.value)}
          />
        ) : (
          <input
            key="filter"
            placeholder="Switch repository…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        )}
      </div>
      <div className="cap">Repositories</div>
      {items.length === 0 && <div className="it t3">No repositories yet</div>}
      {items.map((r) => (
        <button
          type="button"
          key={r.id}
          className={`it${repo?.id === r.id ? ' on' : ''}`}
          onClick={() => select(r.id)}
        >
          <Icon name="folder" size="s" />
          {repo?.id === r.id ? <b>{r.name}</b> : r.name}
          <span className="sp" />
          <span className="t3 mono xs ell" style={{ maxWidth: 200 }}>
            {r.path}
          </span>
        </button>
      ))}
      {isDesktop && (
        <button type="button" className="it t2" onClick={openFolder}>
          <Icon name="plus" size="s" />
          Open folder…
        </button>
      )}
      {repo && worktrees.data && worktrees.data.length > 0 && (
        <>
          <div className="cap">Worktrees of {repo.name}</div>
          {worktrees.data.map((w) => (
            <div key={w.path} className="it">
              <Icon name="wt" size="s" />
              <span className="mono sm">{w.isMain ? 'main checkout' : w.branch}</span>
            </div>
          ))}
        </>
      )}
      {worktrees.error && !isNotImplemented(worktrees.error) && (
        <div className="it bad-t xs">{worktrees.error.message}</div>
      )}
    </div>
  );
}
