import type { GitBranch } from '@aieditor/shared';
import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { PortalPopover } from '../../design/Popover.tsx';
import { useBranches } from '../../domains/git/data.ts';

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
  const branches = useBranches().data ?? [];
  const [q, setQ] = useState('');
  const list = branches
    .filter((b) => b.name !== current && b.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(isDefault(b.name)) - Number(isDefault(a.name)));
  return (
    <PortalPopover anchor={anchor} width={300} onClose={onClose} testId="base-picker">
      <label className="in base-filter">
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
      <div className="base-list">
        {list.length === 0 && <div className="t3 sm base-note">No other branches</div>}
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
    </PortalPopover>
  );
}
