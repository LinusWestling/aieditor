import { APP_NAME, type InstructionFileInfo, type SkillInfo } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/** st-skills (D26): one shared skills folder, a link per skill for Claude, `allowed-tools` flagged, AGENTS.md canonical. */
export function SkillsSettings() {
  const { api, repo, toast } = useApp();
  const [skills, setSkills] = useState<SkillInfo[] | undefined>();
  const [files, setFiles] = useState<InstructionFileInfo[] | undefined>();
  const [err, setErr] = useState<string | undefined>();
  const [preview, setPreview] = useState<InstructionFileInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSkills(await api.call('skills.list', repo ? { repoId: repo.id } : {}));
      setErr(undefined);
    } catch (e) {
      setErr((e as Error).message);
    }
    if (repo) api.call('skills.instructions', { repoId: repo.id }).then(setFiles, () => setFiles(undefined));
  }, [api, repo]);
  useEffect(() => void load(), [load]);

  const link = async (s: SkillInfo, on: boolean) => {
    setBusy(`${s.scope}:${s.name}`);
    try {
      setSkills(
        await api.call(on ? 'skills.link' : 'skills.unlink', {
          repoId: repo?.id,
          name: s.name,
          scope: s.scope,
        }),
      );
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setBusy(null);
  };
  const applyFix = async (f: InstructionFileInfo) => {
    if (!repo || f.file === 'AGENTS.md') return;
    try {
      setFiles(await api.call('skills.instructions.fix', { repoId: repo.id, file: f.file }));
      toast(`Updated ${f.file}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setPreview(null);
  };

  return (
    <>
      <div className="row">
        <span className="chip mono">user · ~/.agents/skills</span>
        {repo && <span className="chip mono">repo · {repo.name}/.agents/skills</span>}
      </div>
      {err && <div className="note-k">{err}</div>}
      <div className="card" style={{ overflowX: 'auto' }}>
        <table className="tbl" data-testid="skills-table">
          <thead>
            <tr>
              <th>Skill</th>
              <th>Scope</th>
              <th>
                <Avatar provider="claude" size="s" />
              </th>
              <th>
                <Avatar provider="codex" size="s" />
              </th>
              <th>
                <Avatar provider="gemini" size="s" />
              </th>
              <th>
                <Avatar provider="kimi" size="s" />
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {skills?.length === 0 && (
              <tr>
                <td colSpan={7} className="t3">
                  No skills yet. Put a folder with a SKILL.md in{' '}
                  <span className="mono">~/.agents/skills</span>
                  {repo ? (
                    <>
                      {' '}
                      or <span className="mono">{repo.name}/.agents/skills</span>
                    </>
                  ) : null}
                  .
                </td>
              </tr>
            )}
            {skills?.map((s) => (
              <tr key={`${s.scope}:${s.source ?? ''}:${s.plugin ?? ''}:${s.name}`} data-skill={s.name}>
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
                    <span className="row" style={{ gap: 6 }}>
                      linked
                      <button
                        type="button"
                        className="btn sm ghost"
                        disabled={busy === `${s.scope}:${s.name}`}
                        onClick={() => link(s, false)}
                      >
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
                    <button
                      type="button"
                      className="btn sm"
                      disabled={busy === `${s.scope}:${s.name}`}
                      onClick={() => link(s, true)}
                    >
                      <Icon name="link" size="s" />
                      Link
                    </button>
                  )}
                </td>
                <td className="t2">reads</td>
                <td className="t2">reads</td>
                <td className="t2">reads</td>
                <td>
                  <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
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
            ))}
          </tbody>
        </table>
      </div>
      <div className="t3 xs">
        A skill that declares allowed-tools can let Claude run them without asking, so it is flagged. Codex,
        Gemini and Kimi read <span className="mono">.agents/skills</span> directly; only Claude needs a link
        per skill.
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
        <div className="veil" data-testid="instr-preview">
          <div className="modal" style={{ width: 560 }}>
            <div className="hd">
              <span className="ttl">Change {preview.file}</span>
            </div>
            <div className="bd">
              <pre className="out mono xs" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                {preview.fix}
              </pre>
              <div className="t3 xs">This edits the repository’s own file, not any CLI’s configuration.</div>
            </div>
            <div className="ft">
              <button type="button" className="btn" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button type="button" className="btn pri" onClick={() => applyFix(preview)}>
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
