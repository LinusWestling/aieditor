import { APP_NAME, type InstructionFileInfo, type SkillInfo } from '@aieditor/shared';
import { useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { Modal } from '../../design/Modal.tsx';
import { skillKey, useInstructions, useSkills } from '../../domains/agents/knowledge/data.ts';
import { useApp } from '../../state/app.tsx';
import { groupSkills, othersRead } from './skillGroups.ts';

const SHARED_SKILL_PROVIDERS = ['codex', 'gemini', 'kimi', 'minimax'] as const;
const SKILL_TABLE_COLUMNS = SHARED_SKILL_PROVIDERS.length + 4;

/** st-skills (D26): one shared skills folder, a link per skill for Claude, `allowed-tools` flagged, AGENTS.md canonical. */
export function SkillsSettings() {
  const { repo } = useApp();
  const { skills, error, link, busy } = useSkills(repo?.id);
  const { files, fix } = useInstructions(repo?.id);
  const [preview, setPreview] = useState<InstructionFileInfo | null>(null);
  const groups = groupSkills(skills ?? []);

  const applyFix = async (f: InstructionFileInfo) => {
    await fix(f);
    setPreview(null);
  };

  return (
    <>
      <div className="row">
        <span className="chip mono">user · ~/.agents/skills</span>
        {repo && <span className="chip mono">repo · {repo.name}/.agents/skills</span>}
      </div>
      {error && <div className="note-k">{error.message}</div>}
      <div className="card scroll-x">
        <table className="tbl" data-testid="skills-table">
          <thead>
            <tr>
              <th>Skill</th>
              <th>Scope</th>
              <th>
                <Avatar provider="claude" size="s" />
              </th>
              {SHARED_SKILL_PROVIDERS.map((provider) => (
                <th key={provider}>
                  <Avatar provider={provider} size="s" />
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {skills?.length === 0 && (
              <tr>
                <td colSpan={SKILL_TABLE_COLUMNS} className="t3">
                  No skills yet. To add one, create a folder for it in{' '}
                  <span className="mono">~/.agents/skills</span>
                  {repo ? (
                    <>
                      {' '}
                      or <span className="mono">{repo.name}/.agents/skills</span>
                    </>
                  ) : null}{' '}
                  and write its instructions in a <span className="mono">SKILL.md</span> file inside.
                </td>
              </tr>
            )}
            {groups.own.map((s) => (
              <SkillRow key={skillKey(s)} s={s} busy={busy} link={link} />
            ))}
            {groups.plugins.map((g) => (
              <PluginRows key={g.name} name={g.name} skills={g.skills} busy={busy} link={link} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="t3 xs">
        A skill that declares allowed-tools can let Claude run them without asking, so it is flagged. Codex,
        Gemini, Kimi and MiniMax read <span className="mono">.agents/skills</span> directly; only Claude needs
        a link per skill.
      </div>
      <div className="sh3">Instructions</div>
      {!repo && <div className="t3 sm">Open a repository to see its instruction files.</div>}
      {files?.map((f) => (
        <div className="card pad row" key={f.file} data-testid={`instr-${f.file}`}>
          <Icon name={f.state === 'imports' ? 'link' : f.state === 'own-text' ? 'warn' : 'file'} size="s" />
          <b className="mono sm">{f.file}</b>
          {f.state === 'canonical' && <span className="chip ac">canonical</span>}
          {f.state === 'imports' && <span className="t3 xs">imports AGENTS.md</span>}
          {f.state === 'own-text' && (
            <span className="t3 xs">has its own text and doesn’t import AGENTS.md</span>
          )}
          {f.state === 'missing' && (
            <span className="t3 xs">{f.file === 'AGENTS.md' ? 'not found' : 'not present (fine)'}</span>
          )}
          <span className="sp" />
          {f.fix && (
            <button type="button" className="btn sm" onClick={() => setPreview(f)}>
              Preview change…
            </button>
          )}
        </div>
      ))}
      <div className="t3 xs">
        {APP_NAME} only writes these files, or a CLI’s config, after showing you the change.
      </div>
      {preview && (
        <Modal
          title={`Change ${preview.file}`}
          width={560}
          onClose={() => setPreview(null)}
          testId="instr-preview"
          footer={
            <>
              <button type="button" className="btn" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button type="button" className="btn pri" onClick={() => void applyFix(preview)}>
                Apply
              </button>
            </>
          }
        >
          <pre className="out mono xs pre-wrap m0">{preview.fix}</pre>
          <div className="t3 xs">This edits the repository’s own file, not any CLI’s configuration.</div>
        </Modal>
      )}
    </>
  );
}

type Link = ReturnType<typeof useSkills>['link'];

function SkillRow({ s, busy, link }: { s: SkillInfo; busy: boolean; link: Link }) {
  const read = othersRead(s);
  return (
    <tr key={skillKey(s)} data-skill={s.name}>
      <td className="mono" title={s.description}>
        {s.name}
      </td>
      <td className="t2">{s.scope}</td>
      <td className="t2">
        {s.name.endsWith('.md') ? (
          <span className="t3">–</span>
        ) : s.source ? (
          <span className="t3">{s.source === 'plugin' ? `plugin ${s.plugin}` : 'Claude only'}</span>
        ) : s.claude === 'linked' ? (
          <span className="row gap-1h">
            linked
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => link(s, false)}>
              Unlink
            </button>
          </span>
        ) : s.claude === 'conflict' ? (
          <span
            className="chip warn"
            title="A real folder or another link is already there; it is left alone"
          >
            <Icon name="warn" size="s" />
            name taken
          </span>
        ) : (
          <button type="button" className="btn sm" disabled={busy} onClick={() => link(s, true)}>
            <Icon name="link" size="s" />
            Link
          </button>
        )}
      </td>
      {SHARED_SKILL_PROVIDERS.map((provider) => (
        <td key={provider} className={read ? 't2' : 't3'}>
          {read ? 'reads' : '–'}
        </td>
      ))}
      <td>
        <span className="row gap-1 wrap">
          {s.allowedTools && s.allowedTools.length > 0 && (
            <span className="chip warn" title={`allowed-tools: ${s.allowedTools.join(', ')}`}>
              <Icon name="warn" size="s" />
              pre-approves tools
            </span>
          )}
          {s.duplicateOf && (
            <span
              className="chip"
              title={`Same name as a ${s.duplicateOf} skill; each CLI resolves it differently`}
            >
              duplicate
            </span>
          )}
          {s.problems?.map((p) => (
            <span className="chip bad" key={p} title={p}>
              {p}
            </span>
          ))}
        </span>
      </td>
    </tr>
  );
}

/** One collapsed row per Claude Code plugin; its skills show when opened. */
function PluginRows({
  name,
  skills,
  busy,
  link,
}: {
  name: string;
  skills: SkillInfo[];
  busy: boolean;
  link: Link;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="sk-grp">
        <td colSpan={SKILL_TABLE_COLUMNS}>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            data-testid={`plugin-${name}`}
          >
            <Icon name={open ? 'cd' : 'cr'} size="s" />
            <span className="mono sm">{name}</span>
            <span className="t3 xs">
              {skills.length} {skills.length === 1 ? 'skill' : 'skills'} from a Claude Code plugin · Claude
              only
            </span>
          </button>
        </td>
      </tr>
      {open && skills.map((s) => <SkillRow key={skillKey(s)} s={s} busy={busy} link={link} />)}
    </>
  );
}
