import type { ProviderId, SkillInfo } from '@aieditor/shared';
import { useEffect, useRef } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { useApp } from '../../state/app.tsx';

/** What the composer inserts for a skill: Claude Code calls `/name` (`/plugin:name`); other agents get asked. */
export function skillInsert(s: SkillInfo, provider: ProviderId): string {
  if (provider === 'claude') return s.source === 'plugin' ? `/${s.plugin}:${s.name} ` : `/${s.name} `;
  return `Use the ${s.name} skill: `;
}

/** The `/word` being typed at the start of the box, or null when the menu should not show. */
export function slashQuery(text: string): string | null {
  const m = /^\/([\w:.-]*)$/.exec(text);
  return m ? (m[1] ?? '').toLowerCase() : null;
}

/** Skills this agent can use, filtered by what follows the slash (name first, then description). */
export function slashMatches(skills: SkillInfo[], provider: ProviderId, q: string): SkillInfo[] {
  const mine = skills.filter((s) => s.linkedInto.includes(provider) && !s.name.endsWith('.md'));
  const full = (s: SkillInfo) => (s.source === 'plugin' ? `${s.plugin}:${s.name}` : s.name).toLowerCase();
  const starts = mine.filter((s) => full(s).startsWith(q) || s.name.toLowerCase().startsWith(q));
  const rest = mine.filter(
    (s) => !starts.includes(s) && (full(s).includes(q) || s.description.toLowerCase().includes(q)),
  );
  return [...starts, ...rest];
}

/** The skills list for the open repo, shared by the composer and its menu. */
export function useSkills(): SkillInfo[] {
  const { repo } = useApp();
  return useRpc('skills.list', repo ? { repoId: repo.id } : {}).data ?? [];
}

/** Pop-up over the composer while the box holds `/word`: arrow keys move, ⏎/⇥ insert, esc closes. */
export function SlashMenu({
  items,
  provider,
  active,
  onPick,
  onHover,
}: {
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
    <div className="pop ag-slash-pop" role="listbox" aria-label="Skills" data-testid="slash-menu">
      <div className="row" style={{ padding: 'var(--s1) var(--s2)' }}>
        <span className="cap grow">Skills</span>
        <span className="t3 xs">⏎ insert · esc close</span>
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
