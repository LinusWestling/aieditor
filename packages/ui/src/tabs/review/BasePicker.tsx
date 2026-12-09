import type { GitBranch } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { PortalPop } from './PortalPop.tsx';

const isDefault = (n: string) => n === 'main' || n === 'master';

/** Default base: the default branch (main / master), else the first other branch. */
export function defaultBase(branches: GitBranch[], current: string | null): string | null {
  const local = branches.filter((b) => !b.remote && b.name !== current);
  return (
    local.find((b) => isDefault(b.name))?.name ??
    branches.find((b) => b.remote && isDefault(b.name.replace(/^[^/]+\//, '')))?.name ??
    local[0]?.name ??
    null
  );
}

/** Base-branch selector popover (cr-base). The choice is remembered per repo and branch by the caller. */
export function BasePicker({
  anchor,
  current,
  chosen,
  upstream,
  onPick,
  onClose,
}: {
  anchor: HTMLElement | null;
  current: string | null;
  chosen: string | null;
  upstream: string | null | undefined;
  onPick: (b: string) => void;
  onClose: () => void;
}) {
  const { api, repo } = useApp();
  const [branches, setBranches] = useState<GitBranch[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (repo) api.call('git.branches', { repoId: repo.id }).then(setBranches, () => {});
  }, [api, repo]);
  const list = branches
    .filter((b) => b.name !== current && b.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(isDefault(b.name)) - Number(isDefault(a.name)));
  return (
    <PortalPop anchor={anchor} width={300} onClose={onClose} testId="base-picker">
      <label className="in" style={{ margin: 2 }}>
        <Icon name="search" size="s" />
        <input
          // biome-ignore lint/a11y/noAutofocus: popover opened by an explicit click
          autoFocus
          placeholder="Filter branches…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onClose()}
        />
      </label>
      <div className="cap">Compare against</div>
      <div style={{ maxHeight: 260, overflow: 'auto' }}>
        {list.length === 0 && (
          <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
            No other branches
          </div>
        )}
        {list.map((b) => (
          <button
            type="button"
            key={b.name}
            className={`it${b.name === chosen ? ' on' : ''}`}
            onClick={() => onPick(b.name)}
          >
            <Icon name="branch" size="s" />
            <span className="mono sm">{b.name}</span>
            <span className="sp" />
            <span className="t3 xs">
              {b.name === upstream
                ? 'your upstream'
                : !b.remote && isDefault(b.name)
                  ? 'default'
                  : (b.ahead ?? 0) > 0
                    ? `${b.ahead} ahead of remote`
                    : ''}
            </span>
          </button>
        ))}
      </div>
    </PortalPop>
  );
}
