import { PROVIDERS, type ProviderId, type SkillInfo } from '@aieditor/shared';
import { useState } from 'react';
import { Dot } from '../../../design/Dot.tsx';
import { Icon } from '../../../design/Icon.tsx';
import { Disclosure } from '../../../design/layout.tsx';
import { useApp } from '../../../state/app.tsx';
import { desktop } from '../../../state/desktop.ts';
import { KnowledgeHeader } from './AgentDetail.tsx';
import { callName, skillKey, useSkills } from './data.ts';

/** One skill opened: link state, problems, how to call it, who uses it, where it lives. */
function SkillBody({ s, busy, onLink }: { s: SkillInfo; busy: boolean; onLink: () => void }) {
  return (
    <>
      {s.claude === 'missing' && (
        <div className="kn-line warn-t">
          <span className="xs grow">Not linked into Claude Code</span>
          <button type="button" className="btn sm" disabled={busy} onClick={onLink}>
            Link
          </button>
        </div>
      )}
      {s.claude === 'conflict' && (
        <div className="xs warn-t">Claude Code has its own skill of this name, so it won’t see this one.</div>
      )}
      {s.problems?.map((p) => (
        <div key={p} className="xs warn-t">
          {p}
        </div>
      ))}
      {s.allowedTools?.length ? (
        <div className="xs warn-t">Pre-approves in Claude: {s.allowedTools.join(', ')}</div>
      ) : null}
      <div className="kn-kv">
        <span className="t3">Call it</span>
        <span>
          <span className="mono">{callName(s)}</span>
          <span className="t3">
            {' '}
            in Claude Code
            {s.linkedInto.some((p) => p !== 'claude') ? '; other agents pick it from its description' : ''}
          </span>
        </span>
        <span className="t3">Used by</span>
        <span>
          {s.linkedInto.length
            ? s.linkedInto.map((p) => PROVIDERS[p as ProviderId]?.label ?? p).join(', ')
            : 'no agent yet'}
        </span>
        <span className="t3">Path</span>
        <span className="mono ell" title={s.path}>
          {s.path}
        </span>
      </div>
      {desktop?.openPath && (
        <div className="row gap-1h">
          <button
            type="button"
            className="btn sm"
            onClick={() => void desktop?.openPath?.(`${s.path}/SKILL.md`)}
          >
            Open SKILL.md
          </button>
          <button type="button" className="btn sm ghost" onClick={() => void desktop?.revealPath?.(s.path)}>
            Show folder
          </button>
        </div>
      )}
    </>
  );
}

/** Every skill the agents can load, grouped by where it lives, filterable, one open at a time. */
export function SkillsView({ onBack }: { onBack: () => void }) {
  const { repo } = useApp();
  const { skills: all, error, link, busy } = useSkills(repo?.id);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const shown = (all ?? []).filter(
    (s) => !q || `${s.name} ${s.description}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const groups: Array<[string, SkillInfo[]]> = [
    [repo ? `This repo · ${repo.name}` : 'This repo', shown.filter((s) => s.scope === 'repo' && !s.source)],
    ['Your skills · every agent', shown.filter((s) => s.scope === 'user' && !s.source)],
    ['Claude Code only', shown.filter((s) => s.source === 'claude')],
    ['From plugins', shown.filter((s) => s.source === 'plugin')],
  ];
  return (
    <div data-testid="kn-skills">
      <KnowledgeHeader
        onBack={onBack}
        title={
          <>
            <b className="sm">Skills</b>
            {all && <span className="t3 xs mono">{all.length}</span>}
          </>
        }
      />
      <div className="acct-sec gap-2">
        <label className="in">
          <Icon name="search" size="s" />
          <input
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
            placeholder="Filter skills"
            aria-label="Filter skills"
            className="grow min0"
          />
        </label>
        {error && <div className="warn-t sm">{error.message}</div>}
        {all && !all.length && (
          <div className="t3 sm">
            No skills yet. Put a folder with a SKILL.md in <span className="mono">~/.agents/skills</span> or
            the repo’s <span className="mono">.agents/skills</span>.
          </div>
        )}
        {groups.map(([label, rows]) =>
          rows.length ? (
            <div key={label} className="stack" style={{ gap: 2 }}>
              <span className="cap">{label}</span>
              {rows.map((s) => {
                const k = skillKey(s);
                const warn = s.claude === 'missing' || s.claude === 'conflict' || !!s.problems?.length;
                return (
                  <Disclosure
                    key={k}
                    label={
                      <span className="row min0">
                        <span className="mono sm" style={{ flex: 'none' }}>
                          {s.name}
                        </span>
                        <span className="t3 xs ell grow">{s.description}</span>
                      </span>
                    }
                    meta={
                      warn ? (
                        <span title="Needs attention">
                          <Dot tone="warn" />
                        </span>
                      ) : undefined
                    }
                    open={open === k}
                    onToggle={() => setOpen(open === k ? '' : k)}
                    testId="kn-skill-row"
                  >
                    <SkillBody s={s} busy={busy} onLink={() => void link(s, true)} />
                  </Disclosure>
                );
              })}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
