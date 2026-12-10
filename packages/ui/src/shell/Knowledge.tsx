import {
  type AgentBackendInfo,
  APP_NAME,
  type BuiltinTool,
  type InstructionFileInfo,
  type McpServerInfo,
  MEMORY_TYPES,
  type MemoryEntry,
  type MemoryType,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type SkillInfo,
} from '@aieditor/shared';
import { type ReactNode, useMemo, useState } from 'react';
import { useRpc } from '../api/hooks.ts';
import { Avatar, Icon } from '../design/Icon.tsx';
import { useSettings } from '../features/settings/useSettings.ts';
import { Meter } from '../features/usage/UsagePanel.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';
import { formatAgo } from '../tabs/agent/sidebar.ts';
import { Markdown } from '../tabs/agent/timeline/Markdown.tsx';

/**
 * The profile menu's drill-in views (approved wireframe): an agent's tools, the skills, and memory.
 * Each shows a short summary row first and opens one group at a time, so the menu stays small.
 */

export type KnowledgeView = { kind: 'agent'; provider: ProviderId } | { kind: 'skills' } | { kind: 'memory' };

const openFile = (p: string) => void desktop?.openPath?.(p);
const reveal = (p: string) => void desktop?.revealPath?.(p);

/** Back button and title row shared by every drill-in view. */
function Head({ title, onBack, children }: { title: ReactNode; onBack: () => void; children?: ReactNode }) {
  return (
    <div className="acct-sec kn-hd">
      <button
        type="button"
        className="btn icon ghost sm"
        onClick={onBack}
        aria-label="Back"
        data-testid="kn-back"
      >
        <Icon name="cl" size="s" />
      </button>
      <div className="row grow" style={{ minWidth: 0 }}>
        {title}
      </div>
      {children}
    </div>
  );
}

/** One collapsible group: label, a short count, and the content only when open. */
function Group({
  label,
  meta,
  warn,
  open,
  onToggle,
  children,
  testid,
}: {
  label: string;
  meta: string;
  warn?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  testid?: string;
}) {
  return (
    <div className={`kn-g${open ? ' open' : ''}`}>
      <button type="button" className="it kn-gh" aria-expanded={open} onClick={onToggle} data-testid={testid}>
        <span className="sm grow">{label}</span>
        <span className={`xs ${warn ? 'warn-t' : 't3'}`}>{meta}</span>
        <Icon name={open ? 'cd' : 'cr'} size="s" />
      </button>
      {open && <div className="kn-gb">{children}</div>}
    </div>
  );
}

/* ---------------- agent: tools ---------------- */

const MCP_GROUPS: Array<[McpServerInfo['scope'][], string]> = [
  [['app'], `Added by ${APP_NAME}`],
  [['user', 'repo'], 'Your config'],
  [['plugin'], 'From plugins'],
  [['cloud'], 'claude.ai connectors'],
];

/**
 * The D39 opt-in, also in Settings → Agents → Delegation (same saved setting, kept in sync by
 * `settings.changed`). Off until the user switches it on; stays as set across restarts.
 */
function KimiAgentApproval() {
  const { settings, patch } = useSettings();
  const on = settings?.hub.kimiAgentApproval === true;
  return (
    <div className="acct-sec" data-testid="kn-kimi-agent-approval">
      <label className="row" style={{ gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={on}
          disabled={!settings}
          onChange={(e) => void patch({ hub: { kimiAgentApproval: e.target.checked } })}
          style={{ marginTop: 3 }}
        />
        <span className="stack" style={{ gap: 2 }}>
          <span className="sm">Let agents approve Kimi</span>
          <span className="t3 xs">
            An orchestrating session may start Kimi and answer its permission requests without asking you.
            Kimi&apos;s terms allow interactive personal use only, so this can get the account suspended.
          </span>
        </span>
      </label>
    </div>
  );
}

export function AgentDetail({
  provider,
  info,
  usage,
  pill,
  skills,
  onBack,
  onSkills,
}: {
  provider: ProviderId;
  info: AgentBackendInfo | undefined;
  usage: ProviderUsage | undefined;
  pill: ReactNode;
  skills: SkillInfo[] | undefined;
  onBack: () => void;
  onSkills: () => void;
}) {
  const { repo } = useApp();
  const tools = useRpc(
    'agents.tools',
    info ? { backend: info.backend, ...(repo ? { repoId: repo.id } : {}) } : null,
  );
  const [open, setOpen] = useState<string>('');
  const [tip, setTip] = useState<BuiltinTool | null>(null);
  const tog = (k: string) => () => setOpen(open === k ? '' : k);
  const t = tools.data;
  const mine = (skills ?? []).filter((s) => s.linkedInto.includes(provider));
  const off = t?.mcp.filter((m) => m.disabled).length ?? 0;
  const windows = usage?.windows.filter((w) => w.usedPct !== null) ?? [];
  const label = PROVIDERS[provider].label;
  return (
    <div data-testid="kn-agent">
      <Head
        onBack={onBack}
        title={
          <>
            <Avatar provider={provider} size="l" />
            <div className="stack" style={{ gap: 3, minWidth: 0 }}>
              <b className="sm ell">{label}</b>
              <div className="row" style={{ gap: 6 }}>
                {pill}
                {info && <span className="t3 xs mono">{info.backend}</span>}
              </div>
            </div>
          </>
        }
      />
      {windows.length > 0 && (
        <div className="acct-sec" style={{ gap: 6 }}>
          {windows.map((w) => (
            <Meter key={w.id} label={w.label} pct={w.usedPct} resets={w.resetsAt} provider={provider} />
          ))}
        </div>
      )}
      {provider === 'kimi' && <KimiAgentApproval />}
      <div className="acct-sec kn-groups">
        {!info && <div className="t3 sm">{label} is not set up on this computer.</div>}
        {info && tools.error && <div className="warn-t sm">{tools.error.message}</div>}
        {info && !t && !tools.error && <div className="t3 sm">Reading its config…</div>}
        {t && (
          <>
            <Group
              label="Built-in tools"
              meta={t.builtin.length ? String(t.builtin.length) : 'not listed'}
              open={open === 'builtin'}
              onToggle={tog('builtin')}
              testid="kn-builtin"
            >
              {t.builtin.length ? (
                <>
                  <div className="kn-chips" onMouseLeave={() => setTip(null)}>
                    {t.builtin.map((b) => (
                      <button
                        type="button"
                        key={b.name}
                        className={`kn-chip mono${tip?.name === b.name ? ' on' : ''}`}
                        title={b.about}
                        onMouseEnter={() => setTip(b)}
                        onFocus={() => setTip(b)}
                        onBlur={() => setTip(null)}
                        data-testid="kn-tool"
                      >
                        {b.name}
                      </button>
                    ))}
                  </div>
                  <div className="kn-tip xs" aria-live="polite" data-testid="kn-tool-tip">
                    {tip ? (
                      <>
                        <b className="mono">{tip.name}</b> {tip.about}
                      </>
                    ) : (
                      <span className="t3">Hover a tool to see what it does.</span>
                    )}
                  </div>
                </>
              ) : (
                <div className="t3 xs">Not known for this CLI yet.</div>
              )}
            </Group>
            <Group
              label="MCP servers"
              meta={`${t.mcp.length}${off ? ` · ${off} off` : ''}`}
              open={open === 'mcp'}
              onToggle={tog('mcp')}
              testid="kn-mcp"
            >
              {MCP_GROUPS.map(([scopes, title]) => {
                const rows = t.mcp.filter((m) => scopes.includes(m.scope));
                if (!rows.length) return null;
                return (
                  <div key={title} className="stack" style={{ gap: 0 }}>
                    <span className="kn-sub">{title}</span>
                    {rows.map((m) => (
                      <div
                        key={`${m.scope}:${m.name}`}
                        className="kn-line"
                        title={[
                          m.name,
                          m.detail,
                          `${m.transport !== 'unknown' ? `${m.transport} · ` : ''}${m.source}`,
                          m.disabled ? 'Turned off in the config' : '',
                        ]
                          .filter(Boolean)
                          .join('\n')}
                        data-testid="kn-mcp-row"
                      >
                        <span
                          className={`dot ${m.disabled ? 'idle' : m.scope === 'cloud' ? 'cold' : 'ok'}`}
                        />
                        <span className="mono sm ell" style={{ flex: '0 1 auto' }}>
                          {m.name}
                        </span>
                        <span className="t3 xs ell grow">{m.detail ?? m.source}</span>
                        {m.disabled && <span className="t3 xs">off</span>}
                      </div>
                    ))}
                  </div>
                );
              })}
            </Group>
            <Group
              label="Skills it loads"
              meta={skills ? String(mine.length) : '…'}
              open={open === 'skills'}
              onToggle={tog('skills')}
              testid="kn-agent-skills"
            >
              {mine.length ? (
                <div className="kn-chips">
                  {mine.map((s) => (
                    <span key={skillKey(s)} className="kn-chip mono" title={s.description}>
                      {provider === 'claude' ? callName(s) : s.name}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="t3 xs">No skills reach {label} yet.</div>
              )}
              <button
                type="button"
                className="btn sm ghost"
                style={{ alignSelf: 'flex-start' }}
                onClick={onSkills}
              >
                All skills
                <Icon name="cr" size="s" />
              </button>
            </Group>
          </>
        )}
      </div>
      {t && (
        <div className="acct-sec kn-foot">
          <span className="t3 xs grow">
            {t.note ?? `Read from ${label}’s own config. ${APP_NAME} never changes it.`}
          </span>
          {t.configFiles[0] && desktop?.openPath && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => openFile(t.configFiles[0] as string)}
            >
              Open config
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- skills ---------------- */

const skillKey = (s: SkillInfo) => `${s.scope}:${s.source ?? ''}:${s.plugin ?? ''}:${s.name}`;
/** How Claude Code calls it: `/name`, a plugin's skill as `/plugin:name`. */
export const callName = (s: SkillInfo) => (s.source === 'plugin' ? `/${s.plugin}:${s.name}` : `/${s.name}`);

export function SkillsView({ onBack }: { onBack: () => void }) {
  const { api, repo, toast } = useApp();
  const list = useRpc('skills.list', repo ? { repoId: repo.id } : {});
  const [skills, setSkills] = useState<SkillInfo[] | undefined>();
  const all = skills ?? list.data;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = (all ?? []).filter(
    (s) => !q || `${s.name} ${s.description}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const link = async (s: SkillInfo) => {
    setBusy(true);
    try {
      setSkills(await api.call('skills.link', { repoId: repo?.id, name: s.name, scope: s.scope }));
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setBusy(false);
  };
  const groups: Array<[string, SkillInfo[]]> = [
    [repo ? `This repo · ${repo.name}` : 'This repo', shown.filter((s) => s.scope === 'repo' && !s.source)],
    ['Your skills · every agent', shown.filter((s) => s.scope === 'user' && !s.source)],
    ['Claude Code only', shown.filter((s) => s.source === 'claude')],
    ['From plugins', shown.filter((s) => s.source === 'plugin')],
  ];
  return (
    <div data-testid="kn-skills">
      <Head
        onBack={onBack}
        title={
          <>
            <b className="sm">Skills</b>
            {all && <span className="t3 xs mono">{all.length}</span>}
          </>
        }
      />
      <div className="acct-sec" style={{ gap: 'var(--s2)' }}>
        <label className="in">
          <Icon name="search" size="s" />
          <input
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
            placeholder="Filter skills"
            aria-label="Filter skills"
            style={{ flex: 1, minWidth: 0 }}
          />
        </label>
        {list.error && <div className="warn-t sm">{list.error.message}</div>}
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
                const isOpen = open === k;
                const unlinked = s.claude === 'missing';
                const warn = unlinked || s.claude === 'conflict' || !!s.problems?.length;
                return (
                  <div key={k} className={`kn-g${isOpen ? ' open' : ''}`}>
                    <button
                      type="button"
                      className="it kn-gh"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? '' : k)}
                      data-testid="kn-skill-row"
                    >
                      <span className="mono sm" style={{ flex: 'none' }}>
                        {s.name}
                      </span>
                      <span className="t3 xs ell grow">{s.description}</span>
                      {warn && <span className="dot warn" title="Needs attention" />}
                      <Icon name={isOpen ? 'cd' : 'cr'} size="s" />
                    </button>
                    {isOpen && (
                      <div className="kn-gb">
                        {unlinked && (
                          <div className="kn-line warn-t">
                            <span className="xs grow">Not linked into Claude Code</span>
                            <button
                              type="button"
                              className="btn sm"
                              disabled={busy}
                              onClick={() => void link(s)}
                            >
                              Link
                            </button>
                          </div>
                        )}
                        {s.claude === 'conflict' && (
                          <div className="xs warn-t">
                            Claude Code has its own skill of this name, so it won’t see this one.
                          </div>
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
                              {s.linkedInto.some((p) => p !== 'claude')
                                ? '; other agents pick it from its description'
                                : ''}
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
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn sm"
                              onClick={() => openFile(`${s.path}/SKILL.md`)}
                            >
                              Open SKILL.md
                            </button>
                            <button type="button" className="btn sm ghost" onClick={() => reveal(s.path)}>
                              Show folder
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

/* ---------------- memory ---------------- */

const INSTR_STATE: Record<InstructionFileInfo['state'], { text: string; warn?: boolean }> = {
  canonical: { text: 'shared by all agents' },
  imports: { text: 'imports AGENTS.md' },
  'own-text': { text: 'doesn’t import AGENTS.md', warn: true },
  missing: { text: 'missing', warn: true },
};

type Draft = { id?: string; type: MemoryType; name: string; description: string; body: string };

function MemoryForm({
  draft,
  onSave,
  onCancel,
}: {
  draft: Draft;
  onSave: (d: Draft) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState(draft);
  const set = (k: keyof Draft) => (e: { currentTarget: { value: string } }) =>
    setD({ ...d, [k]: e.currentTarget.value });
  return (
    <form
      className="kn-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (d.name.trim()) onSave(d);
      }}
      data-testid="kn-memory-form"
    >
      <div className="row" style={{ gap: 6 }}>
        <label className="in grow">
          <input
            value={d.name}
            onChange={set('name')}
            placeholder="Name"
            aria-label="Name"
            style={{ flex: 1 }}
          />
        </label>
        <select className="in" value={d.type} onChange={set('type')} aria-label="Type">
          {MEMORY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>
      <label className="in">
        <input
          value={d.description}
          onChange={set('description')}
          placeholder="One line: when it matters"
          aria-label="Description"
          style={{ flex: 1 }}
        />
      </label>
      <textarea
        className="in kn-ta"
        value={d.body}
        onChange={set('body')}
        placeholder="The fact, and why"
        aria-label="Memory"
        rows={4}
      />
      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
        <button type="button" className="btn sm ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn sm pri" disabled={!d.name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}

export function MemoryView({ onBack }: { onBack: () => void }) {
  const { api, repo, toast } = useApp();
  const mem = useRpc('memory.list', repo ? { repoId: repo.id } : null);
  const instr = useRpc('skills.instructions', repo ? { repoId: repo.id } : null);
  const [files, setFiles] = useState<InstructionFileInfo[] | undefined>();
  const [list, setList] = useState<MemoryEntry[] | undefined>();
  const memories = list ?? mem.data?.memories;
  const [filter, setFilter] = useState<MemoryType | 'all'>('all');
  const [open, setOpen] = useState('');
  const [fixOpen, setFixOpen] = useState('');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState('');
  const [now] = useState(() => Date.now());
  const types = useMemo(
    () => MEMORY_TYPES.filter((t) => (memories ?? []).some((m) => m.type === t)),
    [memories],
  );
  const shown = (memories ?? []).filter((m) => filter === 'all' || m.type === filter);
  const instrFiles = files ?? instr.data;

  const run = async <T,>(p: Promise<T>, ok?: string): Promise<T | undefined> => {
    try {
      const r = await p;
      if (ok) toast(ok);
      return r;
    } catch (e) {
      toast((e as Error).message, 'error');
      return undefined;
    }
  };
  const save = async (d: Draft) => {
    if (!repo) return;
    const r = await run(api.call('memory.save', { repoId: repo.id, ...d }));
    if (r) {
      setList(r.memories);
      setEditing(null);
    }
  };
  const forget = async (m: MemoryEntry) => {
    if (!repo) return;
    const r = await run(api.call('memory.delete', { repoId: repo.id, id: m.id }), `Forgot “${m.name}”`);
    if (r) setList(r.memories);
  };
  const share = async (m: MemoryEntry) => {
    if (!repo) return;
    await run(
      api.call('memory.share', { repoId: repo.id, id: m.id }),
      'Added to AGENTS.md: every agent reads it',
    );
  };
  const fix = async (f: InstructionFileInfo) => {
    if (!repo || f.file === 'AGENTS.md') return;
    const r = await run(
      api.call('skills.instructions.fix', { repoId: repo.id, file: f.file }),
      `Updated ${f.file}`,
    );
    if (r) {
      setFiles(r);
      setFixOpen('');
    }
  };

  return (
    <div data-testid="kn-memory">
      <Head onBack={onBack} title={<b className="sm">Memory</b>}>
        {repo && !editing && (
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => setEditing({ type: 'feedback', name: '', description: '', body: '' })}
            data-testid="kn-memory-add"
          >
            <Icon name="plus" size="s" />
            Add
          </button>
        )}
      </Head>
      {!repo ? (
        <div className="acct-sec t3 sm">Open a repository to see its instructions and memory.</div>
      ) : (
        <>
          <div className="acct-sec" style={{ gap: 2 }}>
            <span className="cap">Instructions · {repo.name}</span>
            {instrFiles?.map((f) => {
              const st = INSTR_STATE[f.state];
              const canFix = !!f.fix && f.file !== 'AGENTS.md';
              return (
                <div key={f.file} className="stack" style={{ gap: 4 }}>
                  <div className="kn-line" data-testid="kn-instr-row">
                    <span className="mono sm">{f.file}</span>
                    <span className={`xs grow ${st.warn ? 'warn-t' : 't3'}`}>{st.text}</span>
                    {canFix && (
                      <button
                        type="button"
                        className="btn sm ghost"
                        onClick={() => setFixOpen(fixOpen === f.file ? '' : f.file)}
                      >
                        Fix
                      </button>
                    )}
                    {f.exists && desktop?.openPath && (
                      <button
                        type="button"
                        className="btn icon sm ghost"
                        aria-label={`Open ${f.file}`}
                        onClick={() => openFile(`${repo.path}/${f.file}`)}
                      >
                        <Icon name="ext" size="s" />
                      </button>
                    )}
                  </div>
                  {fixOpen === f.file && f.fix && (
                    <div className="kn-gb">
                      <pre className="kn-diff mono">{f.fix}</pre>
                      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                        <button type="button" className="btn sm ghost" onClick={() => setFixOpen('')}>
                          Cancel
                        </button>
                        <button type="button" className="btn sm pri" onClick={() => void fix(f)}>
                          Apply
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="acct-sec" style={{ gap: 'var(--s2)' }}>
            <div className="row">
              <span className="cap grow">Saved by agents</span>
              {types.length > 1 && (
                <span className="seg kn-seg">
                  {(['all', ...types] as const).map((t) => (
                    <button
                      type="button"
                      key={t}
                      aria-pressed={filter === t}
                      className={filter === t ? 'on' : ''}
                      onClick={() => setFilter(t)}
                    >
                      {t === 'all' ? `All ${memories?.length ?? ''}` : t}
                    </button>
                  ))}
                </span>
              )}
            </div>
            {editing && !editing.id && (
              <MemoryForm draft={editing} onSave={(d) => void save(d)} onCancel={() => setEditing(null)} />
            )}
            {mem.error && <div className="warn-t sm">{mem.error.message}</div>}
            {memories && !memories.length && !editing && (
              <div className="t3 sm">No memories for this repository yet. Agents add them as they learn.</div>
            )}
            {shown.map((m) => {
              const isOpen = open === m.id;
              if (editing?.id === m.id)
                return (
                  <MemoryForm
                    key={m.id}
                    draft={editing}
                    onSave={(d) => void save(d)}
                    onCancel={() => setEditing(null)}
                  />
                );
              return (
                <div key={m.id} className={`kn-g${isOpen ? ' open' : ''}`}>
                  <button
                    type="button"
                    className="it kn-gh"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? '' : m.id)}
                    data-testid="kn-memory-row"
                  >
                    <Avatar provider={m.provider} size="s" />
                    <span className="sm ell grow">{m.name}</span>
                    <span className="t3 xs mono">
                      {m.type} · {formatAgo(m.updatedAt, now)}
                    </span>
                    <Icon name={isOpen ? 'cd' : 'cr'} size="s" />
                  </button>
                  {isOpen && (
                    <div className="kn-gb">
                      {m.description && <div className="xs t2">{m.description}</div>}
                      <div className="kn-body sm">
                        <Markdown text={m.body} />
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() =>
                            setEditing({
                              id: m.id,
                              type: m.type,
                              name: m.name,
                              description: m.description,
                              body: m.body,
                            })
                          }
                        >
                          <Icon name="edit" size="s" />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn sm ghost"
                          title="Copies it into AGENTS.md, which Codex, Gemini and Kimi read too"
                          onClick={() => void share(m)}
                        >
                          Share with all agents
                        </button>
                        <span className="sp" />
                        {confirm === m.id ? (
                          <>
                            <span className="xs t3">Delete for good?</span>
                            <button type="button" className="btn sm ghost" onClick={() => setConfirm('')}>
                              Keep
                            </button>
                            <button
                              type="button"
                              className="btn sm danger"
                              onClick={() => {
                                setConfirm('');
                                void forget(m);
                              }}
                              data-testid="kn-memory-forget-yes"
                            >
                              Forget
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn sm ghost bad-t"
                            onClick={() => setConfirm(m.id)}
                            data-testid="kn-memory-forget"
                          >
                            Forget
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="acct-sec kn-foot">
            <span className="t3 xs grow">
              Instructions and memory are kept: they are never part of the 30-day cleanup.
            </span>
            {mem.data?.dir && desktop?.revealPath && (
              <button type="button" className="btn sm ghost" onClick={() => reveal(mem.data?.dir as string)}>
                Show folder
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
