import { APP_NAME, type GitStatus, PROVIDERS, type ProviderId, type SessionSummary } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { SELECT_SESSION } from '../review/util.ts';
import './agent.css';
import { liveInSubtree } from './archive.ts';
import { Chat } from './Chat.tsx';
import { DraftChat } from './DraftChat.tsx';
import { HandoffHost } from './hub/index.ts';
import { NativeSessionView } from './native/NativeSessionView.tsx';
import { NativeSwitch } from './native/NativeSwitch.tsx';
import { ResumeDialog } from './Resume.tsx';
import { SessionRail, SessionTree } from './SessionTree.tsx';
import { useAgents, useEscape, useMedia, usePermissions, useSessionList } from './useSessions.ts';

const lastKey = (repoId: string) => `${APP_NAME}.session.${repoId}`;

/** The session to open in a repository: the one last open there, else its newest top-level session. */
function pickFor(repoId: string, all: SessionSummary[]): string | null {
  const mine = all.filter((s) => s.repoId === repoId);
  let last: string | null = null;
  try {
    last = localStorage.getItem(lastKey(repoId));
  } catch {}
  return (
    mine.find((s) => s.id === last)?.id ??
    [...mine].filter((s) => !s.parentId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ??
    null
  );
}

/**
 * Agent tab (W2): session tree, chat with tool cards and approvals, composer with approval modes,
 * new-session dialog, failure states. Native Claude views live in ./native (W3), hub cards in ./hub (W4).
 */
export function AgentTab(_props: { status: GitStatus | undefined }) {
  const { api, repo, setRepo, scope, toast } = useApp();
  const { list: all, loaded } = useSessionList();
  // The sidebar shows this repository's sessions, or every repository's (scope); the rest of the tab only
  // ever deals with the repository the window is in.
  const list = useMemo(
    () => (scope === 'all' ? all : all.filter((s) => s.repoId === repo?.id)),
    [all, scope, repo?.id],
  );
  const repoSessions = useMemo(() => all.filter((s) => s.repoId === repo?.id), [all, repo?.id]);
  const allRef = useRef(all);
  allRef.current = all;
  const perms = usePermissions();
  const { agents, byBackend, reload } = useAgents();
  const narrow = useMedia('(max-width: 1100px)');
  const [picked, setSelectedState] = useState<string | null>(null);
  // A selection that belongs to another repository (the user switched repository) is replaced at once, in
  // this render, so the old repository's chat is never shown under the new one.
  const selected = useMemo(() => {
    const own = all.find((s) => s.id === picked);
    if (!repo || (own && own.repoId === repo.id)) return picked;
    return loaded ? pickFor(repo.id, all) : null;
  }, [picked, all, repo, loaded]);
  const [resume, setResume] = useState(false);

  // New session = a draft: an empty chat, created only when the user sends. An empty draft is dropped when
  // the user looks elsewhere; one with text stays in the list until sent or discarded.
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftActive, setDraftActive] = useState(false);
  const [draftText, setDraftText] = useState(false);
  const [draftProv, setDraftProv] = useState<ProviderId>('claude');
  const [draftKey, setDraftKey] = useState(0);
  const openDraft = useCallback(() => {
    setDraftOpen((open) => {
      if (!open) setDraftKey((k) => k + 1);
      return true;
    });
    setDraftActive(true);
  }, []);
  const dropDraft = useCallback(() => {
    setDraftOpen(false);
    setDraftActive(false);
    setDraftText(false);
  }, []);

  // Selecting a session of another repository moves the whole window to that repository (top bar, Code review,
  // Preview, branch picker) before the session opens, so nothing shows the new chat under the old repository.
  const select = useCallback(
    async (id: string | null) => {
      const target = id ? allRef.current.find((s) => s.id === id) : undefined;
      if (target && repo && target.repoId !== repo.id) {
        try {
          setRepo(await api.call('repo.get', { repoId: target.repoId }));
        } catch (e) {
          toast((e as Error).message, 'error');
          return;
        }
      }
      setSelectedState(id);
      setDraftActive(false);
      if (!draftText) setDraftOpen(false);
      const repoId = target?.repoId ?? repo?.id;
      if (repoId && id) {
        try {
          localStorage.setItem(lastKey(repoId), id);
        } catch {}
      }
    },
    [api, repo, setRepo, toast, draftText],
  );

  // Keep the stored selection in step with what is shown (see `selected` above).
  useEffect(() => {
    if (loaded && selected !== picked) setSelectedState(selected);
  }, [loaded, selected, picked]);

  // The branch picker opens a worktree by selecting the session that lives in it.
  useEffect(() => {
    const on = (e: Event) => select((e as CustomEvent<string>).detail);
    window.addEventListener(SELECT_SESSION, on);
    return () => window.removeEventListener(SELECT_SESSION, on);
  }, [select]);

  // ⌘N: new session.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openDraft();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [openDraft]);

  const [closing, setClosing] = useState<SessionSummary | null>(null);
  const close = (id: string) => setClosing(all.find((x) => x.id === id) ?? null);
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

  // Archive: stops the CLI but keeps the chat. A running session asks first.
  const [archiving, setArchiving] = useState<{ sessions: SessionSummary[]; title: string } | null>(null);
  const cancelArchive = useCallback(() => setArchiving(null), []);
  useEscape(cancelArchive);
  const doArchive = async (targets: SessionSummary[]) => {
    try {
      for (const t of targets) await api.call('session.archive', { sessionId: t.id, archived: true });
      if (targets.length > 1) toast(`Archived ${targets.length} sessions`, 'info');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const archiveOne = (s: SessionSummary) => {
    if (liveInSubtree(all, s).length > 0) setArchiving({ sessions: [s], title: `“${s.title}”` });
    else void doArchive([s]);
  };
  const archiveFinished = (_parent: SessionSummary, kids: SessionSummary[]) => void doArchive(kids);
  const unarchive = async (s: SessionSummary) => {
    try {
      await api.call('session.archive', { sessionId: s.id, archived: false });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const confirmArchive = () => {
    const a = archiving;
    setArchiving(null);
    if (a) void doArchive(a.sessions);
  };

  const cur = all.find((s) => s.id === selected);
  const parent = cur?.parentId ? all.find((s) => s.id === cur.parentId) : undefined;
  const showDraft = draftActive || (loaded && !cur);
  const mountDraft = showDraft || (draftOpen && draftText);
  const mainBusy = repoSessions.some(
    (s) => s.origin !== 'subagent' && ['running', 'waiting', 'starting'].includes(s.state) && !s.archived,
  );
  const tree = narrow ? (
    <SessionRail sessions={list} selected={selected} perms={perms} onSelect={select} onNew={openDraft} />
  ) : (
    <SessionTree
      sessions={list}
      selected={selected}
      perms={perms}
      onSelect={select}
      draft={draftOpen || showDraft ? { provider: draftProv, selected: showDraft } : undefined}
      onNew={openDraft}
      onResume={() => setResume(true)}
      onSelectDraft={() => setDraftActive(true)}
      onArchive={archiveOne}
      onUnarchive={unarchive}
      onArchiveFinished={archiveFinished}
    />
  );

  return (
    <>
      {tree}
      {showDraft ? null : cur && cur.backend === 'claude-native' && !cur.parentId ? (
        // Claude native mode (W3): a chat from Claude's transcript + hooks by default; its TUI on a toggle.
        <NativeSwitch
          key={cur.id}
          s={cur}
          chat={(x) => (
            <Chat
              s={cur}
              parent={parent}
              sessions={repoSessions}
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
              sessions={repoSessions}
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
          sessions={repoSessions}
          info={byBackend.get(cur.backend)}
          perms={perms}
          repoPath={repo?.path}
          narrow={narrow}
          reloadAgents={reload}
          onSelect={select}
          onClose={close}
        />
      ) : null}
      {mountDraft && repo && (
        <div style={{ display: showDraft ? 'contents' : 'none' }}>
          <DraftChat
            key={draftKey}
            agents={agents}
            mainBusy={mainBusy}
            autoFocus={showDraft}
            onProvider={setDraftProv}
            onText={(t) => setDraftText(t.length > 0)}
            onDiscard={draftActive ? dropDraft : undefined}
            onCreated={(n) => {
              dropDraft();
              select(n.id);
            }}
          />
        </div>
      )}
      <HandoffHost sessions={repoSessions} onStarted={(n) => select(n.id)} />
      {archiving && (
        <div className="veil" data-testid="archive-modal">
          <div className="modal" style={{ width: 460 }} role="dialog" aria-modal="true">
            <div className="hd">
              <div className="glyph" style={{ width: 36, height: 36, borderRadius: 11 }}>
                <Icon name="archive" />
              </div>
              <span className="ttl">Archive {archiving.title}?</span>
            </div>
            <div className="bd">
              <div className="t2 sm">
                It is still working. Archiving stops the agent now and moves the session, with its sub-agents,
                to Archived. The chat is kept and you can unarchive it later.
              </div>
            </div>
            <div className="ft">
              <button type="button" className="btn" onClick={cancelArchive}>
                Cancel
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={confirmArchive}
                data-testid="confirm-archive"
              >
                Stop and archive
              </button>
            </div>
          </div>
        </div>
      )}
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
                {all.some((x) => x.parentId === closing.id) ? ', with its sub-agents' : ''}. Edits it made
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
      {resume && repo && (
        <ResumeDialog
          repoId={repo.id}
          agents={agents}
          onClose={() => setResume(false)}
          onCreated={(n) => {
            setResume(false);
            select(n.id);
          }}
        />
      )}
    </>
  );
}
