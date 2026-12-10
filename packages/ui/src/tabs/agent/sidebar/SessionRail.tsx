import type { PermissionRequest, SessionSummary } from '@aieditor/shared';
import { useMemo } from 'react';
import { IconButton } from '../../../design/controls.tsx';
import { Dot, type DotTone } from '../../../design/Dot.tsx';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { stateDot, treeOrder } from '../../../domains/sessions/logic.ts';
import { useApp } from '../../../state/app.tsx';
import { groupByRepo } from '../scope.ts';

/** Collapsed icon rail for narrow windows (sh-narrow): dots still show state. */
export function SessionRail({
  sessions,
  selected,
  perms,
  onSelect,
  onNew,
}: {
  sessions: SessionSummary[];
  selected: string | null;
  perms: PermissionRequest[];
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  const { scope, repos, labelOf } = useApp();
  // In All scope the icons run repository by repository (same order as the sidebar), with a gap and a hairline
  // between runs; the tooltip names the repository.
  const rows = useMemo(() => {
    const live = sessions.filter((s) => !s.archived);
    if (scope !== 'all') return treeOrder(live).map(({ s }) => ({ s, first: false, label: '' }));
    const label = new Map(repos.map((r) => [r.id, labelOf(r)]));
    return groupByRepo(live, repos).flatMap((g, i) =>
      treeOrder(g.sessions).map(({ s }, j) => ({
        s,
        first: i > 0 && j === 0,
        label: label.get(s.repoId) ?? '',
      })),
    );
  }, [sessions, scope, repos, labelOf]);
  const waiting = useMemo(() => new Set(perms.map((p) => p.sessionId)), [perms]);
  return (
    <aside className="panel irail" data-testid="session-rail">
      <span className="btn icon ghost" title="Sessions">
        <Icon name="side" />
      </span>
      {rows.map(({ s, first, label }) => (
        <button
          type="button"
          key={s.id}
          className={`ib${s.id === selected ? ' on' : ''}${first ? ' rs' : ''}`}
          title={label ? `${label} · ${s.title}` : s.title}
          onClick={() => onSelect(s.id)}
        >
          <Avatar provider={s.provider} />
          <Dot tone={stateDot(s.state, waiting.has(s.id)) as DotTone} />
        </button>
      ))}
      <span className="sp" />
      <IconButton icon="plus" label="New session" ghost onClick={onNew} />
    </aside>
  );
}
