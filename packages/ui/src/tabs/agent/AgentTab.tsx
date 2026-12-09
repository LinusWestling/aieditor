import {
  APP_NAME,
  type ApprovalMode,
  type GitStatus,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import './agent.css';
import { AgentPicker } from './AgentPicker.tsx';
import { Chat } from './Chat.tsx';
import { Composer } from './Composer.tsx';
import { HandoffHost } from './hub/index.ts';
import { YoloConfirm } from './Modes.tsx';
import { NewSessionDialog, providerStatus } from './NewSession.tsx';
import { NativeSessionView } from './native/NativeSessionView.tsx';
import { NativeSwitch } from './native/NativeSwitch.tsx';
import { SessionRail, SessionTree } from './SessionTree.tsx';
import {
  useAgents,
  useDefaultMode,
  useEscape,
  useMedia,
  usePermissions,
  useSessionList,
} from './useSessions.ts';

const lastKey = (repoId: string) => `${APP_NAME}.session.${repoId}`;

/**
 * Agent tab (W2): session tree, chat with tool cards and approvals, composer with approval modes,
 * new-session dialog, failure states. Native Claude views live in ./native (W3), hub cards in ./hub (W4).
 */
export function AgentTab({ status }: { status: GitStatus | undefined }) {
  const { api, repo, toast } = useApp();
  const { list, loaded } = useSessionList(repo?.id);
  const perms = usePermissions();
  const { agents, byBackend, reload } = useAgents();
  const narrow = useMedia('(max-width: 1100px)');
  const [selected, setSelectedState] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'new' | 'resume'>(null);

  const select = useCallback(
    (id: string | null) => {
      setSelectedState(id);
      if (repo && id) {
        try {
          localStorage.setItem(lastKey(repo.id), id);
        } catch {}
      }
    },
    [repo],
  );

  // Restore the last session for this repo, else the newest root.
  useEffect(() => {
    if (!repo || !loaded) return;
    if (selected && list.some((s) => s.id === selected)) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(lastKey(repo.id));
    } catch {}
    const pick =
      list.find((s) => s.id === last) ??
      [...list].filter((s) => !s.parentId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    setSelectedState(pick?.id ?? null);
  }, [repo, loaded, list, selected]);

  // ⌘N: new session.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setDialog('new');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const [closing, setClosing] = useState<SessionSummary | null>(null);
  const close = (id: string) => setClosing(list.find((x) => x.id === id) ?? null);
  const cancelClose = useCallback(() => setClosing(null), []);
  useEscape(cancelClose);
  const confirmClose = async () => {
    const s = closing;
    setClosing(null);
    if (!s) return;
    try {
      await api.call('session.close', { sessionId: s.id });
      if (selected === s.id) select(null);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const cur = list.find((s) => s.id === selected);
  const parent = cur?.parentId ? list.find((s) => s.id === cur.parentId) : undefined;
  const branch = status?.branch.branch ?? repo?.head.branch ?? 'detached';
  const tree = narrow ? (
    <SessionRail
      sessions={list}
      selected={selected}
      perms={perms}
      onSelect={select}
      onNew={() => setDialog('new')}
    />
  ) : (
    <SessionTree
      sessions={list}
      selected={selected}
      perms={perms}
      onSelect={select}
      onNew={() => setDialog('new')}
    />
  );

  return (
    <>
      {tree}
      {cur && cur.backend === 'claude-native' && !cur.parentId ? (
        // Claude native mode (W3): a chat from Claude's transcript + hooks by default; its TUI on a toggle.
        <NativeSwitch
          key={cur.id}
          s={cur}
          chat={(x) => (
            <Chat
              s={cur}
              parent={parent}
              sessions={list}
              info={byBackend.get(cur.backend)}
              perms={perms}
              repoPath={repo?.path}
              narrow={narrow}
              reloadAgents={reload}
              onSelect={select}
              onClose={close}
              headerExtra={x.headerExtra}
              aboveComposer={x.aboveComposer}
              onSent={x.onSent}
            />
          )}
          terminal={(x) => (
            <NativeSessionView
              s={cur}
              sessions={list}
              info={byBackend.get(cur.backend)}
              headerExtra={x.headerExtra}
              onSelect={select}
            />
          )}
        />
      ) : cur ? (
        <Chat
          key={cur.id}
          s={cur}
          parent={parent}
          sessions={list}
          info={byBackend.get(cur.backend)}
          perms={perms}
          repoPath={repo?.path}
          narrow={narrow}
          reloadAgents={reload}
          onSelect={select}
          onClose={close}
        />
      ) : (
        <EmptyState
          status={status}
          agents={agents}
          onNew={(t) => setDialog(t)}
          onCreated={(id) => select(id)}
        />
      )}
      <HandoffHost sessions={list} onStarted={(n) => select(n.id)} />
      {closing && (
        <div className="veil" data-testid="close-modal">
          <div className="modal" style={{ width: 460 }} role="dialog" aria-modal="true">
            <div className="hd">
              <div className="glyph" style={{ width: 36, height: 36, borderRadius: 11 }}>
                <Icon name="x" />
              </div>
              <span className="ttl">Close “{closing.title}”?</span>
            </div>
            <div className="bd">
              <div className="t2 sm">
                {PROVIDERS[closing.provider].label} stops and the session leaves this list
                {list.some((x) => x.parentId === closing.id) ? ', with its sub-agents' : ''}. Edits it made
                stay in your files; review or revert them in Code review.
              </div>
            </div>
            <div className="ft">
              <button type="button" className="btn" onClick={cancelClose}>
                Cancel
              </button>
              <button type="button" className="btn danger" onClick={confirmClose} data-testid="confirm-close">
                Close session
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog && repo && (
        <NewSessionDialog
          repoId={repo.id}
          repoName={repo.name}
          branch={branch}
          agents={agents}
          sessions={list}
          initialTab={dialog}
          onClose={() => setDialog(null)}
          onCreated={(s) => {
            setDialog(null);
            select(s.id);
          }}
        />
      )}
    </>
  );
}

/** No sessions yet (ag-empty): one input; the agent picker lives in the composer. */
const PICK_KEY = `${APP_NAME}.agentPick`;
function readPick(): { provider: ProviderId; model?: string } {
  try {
    const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? 'null') as {
      provider?: string;
      model?: string;
    } | null;
    if (v?.provider && v.provider in PROVIDERS)
      return { provider: v.provider as ProviderId, ...(v.model ? { model: v.model } : {}) };
  } catch {}
  return { provider: 'claude' };
}
function savePick(v: { provider: ProviderId; model?: string }) {
  try {
    localStorage.setItem(PICK_KEY, JSON.stringify(v));
  } catch {}
}

function EmptyState({
  status,
  agents,
  onNew,
  onCreated,
}: {
  status: GitStatus | undefined;
  agents: ReturnType<typeof useAgents>['agents'];
  onNew: (t: 'new' | 'resume') => void;
  onCreated: (id: string) => void;
}) {
  const { api, repo, toast } = useApp();
  const ids = Object.keys(PROVIDERS) as ProviderId[];
  // Last pick (harness + model), else the first ready harness once agents are known (never a missing CLI).
  const [pick, setPick] = useState<{ provider: ProviderId; model?: string }>(readPick);
  const provider = pick.provider;
  const def = useDefaultMode(providerStatus(provider, agents).backend);
  const [picked, setMode] = useState<ApprovalMode | null>(null);
  const mode = picked ?? def;
  const [yoloAsk, setYoloAsk] = useState(false);
  useEffect(() => {
    if (!agents) return;
    if (!providerStatus(provider, agents).ok) {
      const ok = ids.find((p) => providerStatus(p, agents).ok);
      if (ok) setPick({ provider: ok });
    }
  }, [agents, provider, ids]);
  const st = providerStatus(provider, agents);
  const info = agents?.find((a) => a.backend === st.backend);
  const summary = status
    ? `${repo?.name} · ${status.branch.branch ?? 'detached'} · ${status.clean ? 'clean' : `${status.entries.length} changed`}`
    : (repo?.name ?? 'No repository open');
  const picker = (
    <AgentPicker
      agents={agents}
      provider={provider}
      model={pick.model}
      onPick={(p, model) => {
        const next = { provider: p, ...(model ? { model } : {}) };
        setPick(next);
        savePick(next);
      }}
    />
  );
  return (
    <section className="panel grow" style={{ position: 'relative' }} data-testid="agent-tab">
      <div className="empty" style={{ gap: 'var(--s5)' }}>
        <div className="glyph">
          <Icon name="agent" />
        </div>
        <div className="xxl">What should we work on?</div>
        <div className="t2" style={{ marginTop: -12 }} data-testid="repo-summary">
          {summary}
        </div>
        <div style={{ width: 'min(600px, 100%)', textAlign: 'left' }}>
          <Composer
            placeholder="Describe a task. Pick who does it below."
            mode={mode}
            info={info}
            provider={provider}
            working={false}
            disabled={!repo || !st.ok}
            picker={picker}
            onMode={(m) => (m === 'yolo' ? setYoloAsk(true) : setMode(m))}
            onSend={async (text) => {
              if (!repo || !st.backend) return false;
              try {
                const s = await api.call('session.create', {
                  repoId: repo.id,
                  provider,
                  backend: st.backend,
                  mode,
                  worktree: 'main',
                  ...(pick.model ? { model: pick.model } : {}),
                  prompt: text,
                });
                onCreated(s.id);
                return true;
              } catch (e) {
                toast((e as Error).message, 'error');
                return false;
              }
            }}
          />
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => onNew('new')}>
            <Icon name="plus" size="s" />
            New session with options…
          </button>
          <button type="button" className="btn ghost" onClick={() => onNew('resume')}>
            <Icon name="history" size="s" />
            Resume a past CLI session…
          </button>
        </div>
      </div>
      {yoloAsk && (
        <YoloConfirm
          title="New session"
          provider={provider}
          native={info?.modes.find((m) => m.mode === 'yolo')?.native}
          onCancel={() => setYoloAsk(false)}
          onConfirm={() => {
            setYoloAsk(false);
            setMode('yolo');
          }}
        />
      )}
    </section>
  );
}
