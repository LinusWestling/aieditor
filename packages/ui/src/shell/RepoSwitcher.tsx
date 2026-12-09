import { useState } from 'react';
import { useRpc } from '../api/hooks.ts';
import { Icon } from '../design/Icon.tsx';
import { WorktreeSection } from '../features/worktrees/WorktreeSection.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';

/** "feat/tide-chart ↑2 ↓1 · 4 changed", "dev · clean": that repository's own Git status; the path while it cannot be read. */
function RepoStatus({ repoId, path, folder }: { repoId: string; path: string; folder: boolean }) {
  const st = useRpc('git.status', folder ? null : { repoId });
  const s = st.data;
  if (folder) {
    return <span className="t2 xs">folder</span>;
  }
  if (!s) {
    return (
      <span className="t2 mono xs ell" style={{ maxWidth: 200 }}>
        {st.loading ? '' : path}
      </span>
    );
  }
  const n = s.entries.length;
  const sync = [s.branch.ahead ? `↑${s.branch.ahead}` : '', s.branch.behind ? `↓${s.branch.behind}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <span className="t2 mono xs ell" style={{ maxWidth: 220 }} title={path} data-testid="repo-status">
      {[s.branch.branch ?? 'detached', sync].filter(Boolean).join(' ')} · {n === 0 ? 'clean' : `${n} changed`}
    </span>
  );
}

/** sh-switcher: repositories with status, plus the current repo's worktrees (W4: features/worktrees). */
export function RepoSwitcher({ onClose }: { onClose: () => void }) {
  const { api, repo, setRepo, repos, scope, setScope, toast, labelOf } = useApp();
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false);
  const isDesktop = api.role === 'desktop';

  const open = async (path: string) => {
    try {
      setRepo(await api.call('repo.open', { path, folder: true }));
      setScope('repo');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const select = async (repoId: string) => {
    try {
      setRepo(await api.call('repo.get', { repoId }));
      setScope('repo');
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

  const needle = q.trim().toLowerCase();
  // Repositories by recency (the daemon's order), folders after them.
  const items = [
    ...repos.filter((r) => r.kind !== 'folder'),
    ...repos.filter((r) => r.kind === 'folder'),
  ].filter((r) => labelOf(r).toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle));
  // Typing "all" finds the scope row too; Enter takes it when the text is "all ...", else the first repository.
  const showAll = !needle || 'all repositories'.includes(needle);
  const toggleScope = () => {
    setScope(scope === 'all' ? 'repo' : 'all');
    onClose();
  };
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
              if (e.key !== 'Enter') return;
              if (showAll && (/^all\b/.test(needle) || !items[0])) toggleScope();
              else if (items[0]) void select(items[0].id);
            }}
          />
        )}
      </div>
      {showAll && (
        <button type="button" className="it" onClick={toggleScope} data-testid="scope-all">
          <Icon name="side" size="s" />
          {scope === 'all' ? 'This repository' : 'All repositories'}
          <span className="sp" />
          <span className="t2 xs">⌘⇧A</span>
        </button>
      )}
      <div className="sep" />
      {items.length === 0 && <div className="it t3">No repositories yet</div>}
      {items.map((r) => (
        <button
          type="button"
          key={r.id}
          className={`it${scope === 'repo' && repo?.id === r.id ? ' on' : ''}`}
          onClick={() => select(r.id)}
        >
          <Icon name={r.kind === 'folder' ? 'folder' : 'branch'} size="s" />
          {scope === 'repo' && repo?.id === r.id ? <b>{labelOf(r)}</b> : labelOf(r)}
          <span className="sp" />
          <RepoStatus repoId={r.id} path={r.path} folder={r.kind === 'folder'} />
        </button>
      ))}
      {isDesktop && (
        <button type="button" className="it t2" onClick={openFolder}>
          <Icon name="plus" size="s" />
          Open folder or repository…
        </button>
      )}
      {repo && repo.kind === 'repo' && <WorktreeSection repo={repo} onClose={onClose} />}
    </div>
  );
}
