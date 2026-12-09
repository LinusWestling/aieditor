import { useState } from 'react';
import { useRpc } from '../api/hooks.ts';
import { Icon } from '../design/Icon.tsx';
import { WorktreeSection } from '../features/worktrees/WorktreeSection.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';

/** "feat/tide-chart ↑2 ↓1 · 4", "dev · clean": that repository's own Git status; the path while it cannot be read. */
function RepoStatus({ repoId, path }: { repoId: string; path: string }) {
  const st = useRpc('git.status', { repoId });
  const s = st.data;
  if (!s) {
    return (
      <span className="t3 mono xs ell" style={{ maxWidth: 200 }}>
        {st.loading ? '' : path}
      </span>
    );
  }
  const n = s.entries.length;
  const sync = [s.branch.ahead ? `↑${s.branch.ahead}` : '', s.branch.behind ? `↓${s.branch.behind}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <span className="t3 mono xs ell" style={{ maxWidth: 220 }} title={path} data-testid="repo-status">
      {[s.branch.branch ?? 'detached', sync].filter(Boolean).join(' ')} · {n === 0 ? 'clean' : n}
    </span>
  );
}

/** sh-switcher: repositories with status, plus the current repo's worktrees (W4: features/worktrees). */
export function RepoSwitcher({ onClose }: { onClose: () => void }) {
  const { api, repo, setRepo, toast } = useApp();
  const recent = useRpc('repo.recent', {});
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
            // biome-ignore lint/a11y/noAutofocus: opening the switcher is a request to type a repository name
            autoFocus
            placeholder="Switch repository…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && items[0]) void select(items[0].id);
            }}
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
          <RepoStatus repoId={r.id} path={r.path} />
        </button>
      ))}
      {isDesktop && (
        <button type="button" className="it t2" onClick={openFolder}>
          <Icon name="plus" size="s" />
          Open folder…
        </button>
      )}
      {repo && <WorktreeSection repo={repo} onClose={onClose} />}
    </div>
  );
}
