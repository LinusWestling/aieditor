import type { ProviderId, SkillInfo } from '@aieditor/shared';
import { useEffect, useRef } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';
import { skillInsert } from './slash.ts';

export { skillInsert, slashMatches, slashQuery } from './slash.ts';

/** The skills list for the open repo, shared by the composer and its menu. */
export function useSkills(): SkillInfo[] {
  const { repo } = useApp();
  return useRpc('skills.list', repo ? { repoId: repo.id } : {}).data ?? [];
}

export function slashOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`;
}

/** Pop-up over the composer while a `/word` is typed (at the start or after a space): ↑↓ move, ⏎/⇥ insert, esc closes. */
export function SlashMenu({
  id,
  items,
  provider,
  active,
  onPick,
  onHover,
}: {
  id: string;
  items: SkillInfo[];
  provider: ProviderId;
  active: number;
  onPick: (s: SkillInfo) => void;
  onHover: (i: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the highlighted row changes
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <div id={id} className="pop ag-slash-pop" role="listbox" aria-label="Skills" data-testid="slash-menu">
      <div className="row" style={{ padding: 'var(--s1) var(--s2)' }}>
        <span className="cap grow">Skills</span>
        <span className="t3 xs">↑↓ · ⏎ or ⇥ insert · esc close</span>
      </div>
      <div ref={list} className="ag-slash-list">
        {items.length === 0 && (
          <div className="t3 sm" style={{ padding: 'var(--s2)' }}>
            No skill matches. Skills live in .agents/skills (every agent) or .claude/skills (Claude only).
          </div>
        )}
        {items.map((s, i) => (
          <button
            type="button"
            role="option"
            tabIndex={-1}
            id={slashOptionId(id, i)}
            aria-selected={i === active}
            key={`${s.scope}:${s.source ?? ''}:${s.plugin ?? ''}:${s.name}`}
            className={`it ag-slash-it${i === active ? ' on' : ''}`}
            onMouseEnter={() => onHover(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(s)}
            data-testid="slash-item"
          >
            <span className="mono sm" style={{ flex: 'none' }}>
              {provider === 'claude' ? skillInsert(s, provider).trim() : s.name}
            </span>
            <span className="t3 xs ell grow">{s.description}</span>
            <span className="t3 xs" style={{ flex: 'none' }}>
              {s.source === 'plugin' ? s.plugin : s.scope === 'repo' ? 'repo' : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
