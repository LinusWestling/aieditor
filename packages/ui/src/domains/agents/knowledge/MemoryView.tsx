import { type InstructionFileInfo, MEMORY_TYPES, type MemoryEntry, type MemoryType } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { Segmented } from '../../../design/controls.tsx';
import { Avatar, Icon } from '../../../design/Icon.tsx';
import { Disclosure } from '../../../design/layout.tsx';
import { useApp } from '../../../state/app.tsx';
import { desktop } from '../../../state/desktop.ts';
import { formatAgo } from '../../../tabs/agent/sidebar.ts';
import { Markdown } from '../../../tabs/agent/timeline/Markdown.tsx';
import { KnowledgeHeader } from './AgentDetail.tsx';
import { type MemoryDraft, useInstructions, useMemory } from './data.ts';
import { MemoryForm } from './MemoryForm.tsx';

const INSTR_STATE: Record<InstructionFileInfo['state'], { text: string; warn?: boolean }> = {
  canonical: { text: 'shared by all agents' },
  imports: { text: 'imports AGENTS.md' },
  'own-text': { text: 'doesn’t import AGENTS.md', warn: true },
  missing: { text: 'missing', warn: true },
};

const EMPTY_DRAFT: MemoryDraft = { type: 'feedback', name: '', description: '', body: '' };

/** AGENTS.md and each CLI's file: whether it shares AGENTS.md, with the fix shown before it is applied. */
function Instructions({ repo }: { repo: { id: string; name: string; path: string } }) {
  const { files, fix } = useInstructions(repo.id);
  const [fixOpen, setFixOpen] = useState('');
  return (
    <div className="acct-sec" style={{ gap: 2 }}>
      <span className="cap">Instructions · {repo.name}</span>
      {files?.map((f) => {
        const st = INSTR_STATE[f.state];
        const canFix = !!f.fix && f.file !== 'AGENTS.md';
        return (
          <div key={f.file} className="stack gap-1">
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
                  onClick={() => void desktop?.openPath?.(`${repo.path}/${f.file}`)}
                >
                  <Icon name="ext" size="s" />
                </button>
              )}
            </div>
            {fixOpen === f.file && f.fix && (
              <div className="kn-gb">
                <pre className="kn-diff mono">{f.fix}</pre>
                <div className="row gap-1h kn-end">
                  <button type="button" className="btn sm ghost" onClick={() => setFixOpen('')}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn sm pri"
                    onClick={async () => {
                      if (await fix(f)) setFixOpen('');
                    }}
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One memory opened: its text, Edit, Share with all agents, and Forget (asks once more inline). */
function MemoryBody({
  m,
  onEdit,
  onShare,
  onForget,
}: {
  m: MemoryEntry;
  onEdit: () => void;
  onShare: () => void;
  onForget: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      {m.description && <div className="xs t2">{m.description}</div>}
      <div className="kn-body sm">
        <Markdown text={m.body} />
      </div>
      <div className="row gap-1h">
        <button type="button" className="btn sm" onClick={onEdit}>
          <Icon name="edit" size="s" />
          Edit
        </button>
        <button
          type="button"
          className="btn sm ghost"
          title="Copies it into AGENTS.md, which Codex, Gemini and Kimi read too"
          onClick={onShare}
        >
          Share with all agents
        </button>
        <span className="sp" />
        {confirm ? (
          <>
            <span className="xs t3">Delete for good?</span>
            <button type="button" className="btn sm ghost" onClick={() => setConfirm(false)}>
              Keep
            </button>
            <button
              type="button"
              className="btn sm danger"
              onClick={() => {
                setConfirm(false);
                onForget();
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
            onClick={() => setConfirm(true)}
            data-testid="kn-memory-forget"
          >
            Forget
          </button>
        )}
      </div>
    </>
  );
}

/** The memory drill-in: the repo's instruction files, then what agents saved, filterable by type. */
export function MemoryView({ onBack }: { onBack: () => void }) {
  const { repo } = useApp();
  const mem = useMemory(repo?.id);
  const memories = mem.list?.memories;
  const [filter, setFilter] = useState<MemoryType | 'all'>('all');
  const [open, setOpen] = useState('');
  const [editing, setEditing] = useState<MemoryDraft | null>(null);
  const [now] = useState(() => Date.now());
  const types = useMemo(
    () => MEMORY_TYPES.filter((t) => (memories ?? []).some((m) => m.type === t)),
    [memories],
  );
  const shown = (memories ?? []).filter((m) => filter === 'all' || m.type === filter);
  const dir = mem.list?.dir;
  const save = async (d: MemoryDraft) => {
    if (await mem.save(d)) setEditing(null);
  };
  const form = (draft: MemoryDraft) => (
    <MemoryForm
      key={draft.id ?? 'new'}
      draft={draft}
      onSave={(d) => void save(d)}
      onCancel={() => setEditing(null)}
    />
  );

  return (
    <div data-testid="kn-memory">
      <KnowledgeHeader
        onBack={onBack}
        title={<b className="sm">Memory</b>}
        actions={
          repo &&
          !editing && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => setEditing(EMPTY_DRAFT)}
              data-testid="kn-memory-add"
            >
              <Icon name="plus" size="s" />
              Add
            </button>
          )
        }
      />
      {!repo ? (
        <div className="acct-sec t3 sm">Open a repository to see its instructions and memory.</div>
      ) : (
        <>
          <Instructions repo={repo} />
          <div className="acct-sec gap-2">
            <div className="row">
              <span className="cap grow">Saved by agents</span>
              {types.length > 1 && (
                <Segmented
                  className="kn-seg"
                  ariaLabel="Memory type"
                  value={filter}
                  onChange={setFilter}
                  options={(['all', ...types] as const).map((t) => ({
                    value: t,
                    label: t === 'all' ? `All ${memories?.length ?? ''}` : t,
                  }))}
                />
              )}
            </div>
            {editing && !editing.id && form(editing)}
            {mem.error && <div className="warn-t sm">{mem.error.message}</div>}
            {memories && !memories.length && !editing && (
              <div className="t3 sm">No memories for this repository yet. Agents add them as they learn.</div>
            )}
            {shown.map((m) =>
              editing?.id === m.id ? (
                form(editing)
              ) : (
                <Disclosure
                  key={m.id}
                  label={
                    <span className="row min0">
                      <Avatar provider={m.provider} size="s" />
                      <span className="ell grow">{m.name}</span>
                    </span>
                  }
                  meta={
                    <span className="mono">
                      {m.type} · {formatAgo(m.updatedAt, now)}
                    </span>
                  }
                  open={open === m.id}
                  onToggle={() => setOpen(open === m.id ? '' : m.id)}
                  testId="kn-memory-row"
                >
                  <MemoryBody
                    m={m}
                    onEdit={() =>
                      setEditing({
                        id: m.id,
                        type: m.type,
                        name: m.name,
                        description: m.description,
                        body: m.body,
                      })
                    }
                    onShare={() => void mem.share(m)}
                    onForget={() => void mem.forget(m)}
                  />
                </Disclosure>
              ),
            )}
          </div>
          <div className="acct-sec kn-foot">
            <span className="t3 xs grow">
              Instructions and memory are kept: they are never part of the 30-day cleanup.
            </span>
            {dir && desktop?.revealPath && (
              <button type="button" className="btn sm ghost" onClick={() => void desktop?.revealPath?.(dir)}>
                Show folder
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
