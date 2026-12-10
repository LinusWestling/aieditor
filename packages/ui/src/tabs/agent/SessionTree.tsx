import {
  formatTool,
  type PermissionRequest,
  PROVIDERS,
  type ProviderId,
  type SessionSummary,
} from '@aieditor/shared';
import {
  type KeyboardEvent as ReactKeyEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { finishedChildren, groupArchived, isLive } from './archive.ts';
import { ProviderDot } from './ProviderDot.tsx';
import { countsText, groupByRepo, isFolded, readRepoFolds, writeRepoFolds } from './scope.ts';
import {
  agentLabel,
  agentParts,
  below,
  buildTree,
  childKind,
  clampSide,
  cleanLine,
  countTitle,
  elapsedShort,
  formatAgo,
  matchesFilter,
  parentActivity,
  readCollapsed,
  readSideWidth,
  SIDE_DEFAULT,
  SIDE_MAX,
  SIDE_MIN,
  subCounts,
  type Tree,
  writeCollapsed,
  writeSideWidth,
} from './sidebar.ts';
import { stateDot, treeOrder } from './useSessions.ts';

export function YoloTag() {
  return (
    <span className="yolo-tag" title="Yolo: this session runs without approval prompts">
      <Icon name="bolt" />
      YOLO
    </span>
  );
}

type Tone = 'run' | 'need' | 'bad' | '';
function toneOf(s: SessionSummary, waiting: boolean): Tone {
  if (waiting || s.state === 'waiting') return 'need';
  if (s.state === 'running' || s.state === 'starting') return 'run';
  if (s.state === 'error') return 'bad';
  return '';
}

/** The muted status line under a name. Mode and "sub-agent" are not repeated here: the composer and the nesting say it. */
function statusText(
  s: SessionSummary,
  waiting: boolean,
  parent?: SessionSummary,
): { text: string; cls: string } {
  if (s.archived) return { text: 'Archived', cls: '' };
  if (s.statusLine === 'stopping') return { text: 'Stopping…', cls: '' };
  // "worktree": a child working in its own checkout, not its parent's.
  const ownWt = parent !== undefined && s.worktreePath !== parent.worktreePath;
  if (waiting) return { text: ownWt ? 'needs you · worktree' : 'needs you', cls: 'need' };
  if (s.state === 'error')
    return { text: s.statusLine ?? 'stopped', cls: s.statusLine === 'signed out' ? 'need' : 'bad' };
  const line = s.statusLine && s.statusLine !== 'own sub-agent' ? cleanLine(s.statusLine) : undefined;
  const text = line ?? (s.state === 'idle' ? 'Idle' : s.state === 'done' ? 'Done' : s.state);
  return { text, cls: s.state === 'waiting' ? 'need' : '' };
}

interface MenuItem {
  label: string;
  icon: string;
  run: () => void;
  testid: string;
}
interface MenuState {
  items: MenuItem[];
  x: number;
  y: number;
  testid: string;
}

/** A small popup menu at a point (row context menu, the + button's menu). Arrow keys move, Esc closes. */
function PopMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const host = document.querySelector('.win.app') as HTMLElement | null;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const items = [...(ref.current?.querySelectorAll('button') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        const n = items.length;
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n]?.focus();
      }
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    window.addEventListener('blur', onClose);
    ref.current?.querySelector('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  if (!host) return null;
  const h = host.getBoundingClientRect();
  const left = Math.max(8, Math.min(menu.x - h.left, h.width - 248));
  const top = Math.max(8, Math.min(menu.y - h.top, h.height - 40 - menu.items.length * 34));
  return createPortal(
    <div ref={ref} className="pop" style={{ left, top, width: 240 }} role="menu" data-testid={menu.testid}>
      {menu.items.map((it) => (
        <button
          key={it.testid}
          type="button"
          role="menuitem"
          className="it"
          data-testid={it.testid}
          onClick={() => {
            onClose();
            it.run();
          }}
        >
          <Icon name={it.icon} size="s" />
          {it.label}
        </button>
      ))}
    </div>,
    host,
  );
}

/** Re-render now and then so relative times stay current. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const ICON_OF = { completed: '✓', failed: '✗', cancelled: '–' } as const;

/** Session tree (ag-chat left panel): quiet rows, sub-sessions nested on one guide line, resizable. */
export function SessionTree({
  sessions,
  selected,
  perms,
  draft,
  onSelect,
  onNew,
  onResume,
  onSelectDraft,
  onArchive,
  onUnarchive,
  onArchiveFinished,
}: {
  sessions: SessionSummary[];
  selected: string | null;
  perms: PermissionRequest[];
  /** A new-session draft (no session exists until the user sends). */
  draft?: { provider: ProviderId; selected: boolean } | undefined;
  onSelect: (id: string) => void;
  onNew: () => void;
  /** "Resume a CLI session": opens the resume list. */
  onResume: () => void;
  onSelectDraft: () => void;
  /** Archive one session (the caller confirms when it is running). */
  onArchive: (s: SessionSummary) => void;
  onUnarchive: (s: SessionSummary) => void;
  /** Archive these finished children of `parent` in one go. */
  onArchiveFinished: (parent: SessionSummary, children: SessionSummary[]) => void;
}) {
  const { api, toast, scope, setScope, repos, repo, labelOf } = useApp();
  const now = useNow(sessions.some(isLive) ? 5000 : 30_000);
  const { active, archived } = useMemo(() => groupArchived(sessions), [sessions]);
  const tree = useMemo(() => buildTree(active), [active]);
  const archTree = useMemo(() => buildTree(archived), [archived]);
  const tags = useMemo(
    () => sameTitleTags([...sessions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))),
    [sessions],
  );
  const byId = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);
  const permSet = useMemo(() => new Set(perms.map((p) => p.sessionId)), [perms]);
  /* "All repositories": one heading per repository in a fixed order, quiet ones folded (choice kept per repo) */
  const allScope = scope === 'all';
  const groups = useMemo(
    () =>
      allScope ? groupByRepo(sessions, repos, permSet).map((g) => ({ g, tree: buildTree(g.sessions) })) : [],
    [allScope, sessions, repos, permSet],
  );
  const repoName = useMemo(() => new Map(repos.map((r) => [r.id, labelOf(r)])), [repos, labelOf]);
  const [folds, setFolds] = useState(readRepoFolds);
  const toggleGroup = (id: string, folded: boolean) =>
    setFolds((cur) => {
      const next = { ...cur, [id]: !folded };
      writeRepoFolds(next);
      return next;
    });
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useRef(() => setMenu(null)).current;
  const selectedArchived = archived.some((s) => s.id === selected);
  const [openArchived, setOpenArchived] = useState(false);
  const archivedShown = openArchived || selectedArchived;

  /* filter */
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = filterOpen ? query.trim().toLowerCase() : '';
  const searchBtn = useRef<HTMLButtonElement>(null);
  const closeFilter = () => {
    setFilterOpen(false);
    setQuery('');
    searchBtn.current?.focus();
  };

  /* folded parents (persisted per session) and unfolded "finished" groups */
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [showFin, setShowFin] = useState<Set<string>>(() => new Set());
  const toggleCollapsed = useCallback((id: string, to?: boolean) => {
    setCollapsed((cur) => {
      const next = new Set(cur);
      const want = to ?? !next.has(id);
      if (want) next.add(id);
      else next.delete(id);
      writeCollapsed(next);
      return next;
    });
  }, []);
  // A selected sub-session must not hide inside a folded parent.
  useEffect(() => {
    if (!selected) return;
    const open: string[] = [];
    for (let s = byId.get(selected); s?.parentId; s = byId.get(s.parentId)) open.push(s.parentId);
    if (open.some((id) => collapsed.has(id))) {
      setCollapsed((cur) => {
        const next = new Set(cur);
        for (const id of open) next.delete(id);
        writeCollapsed(next);
        return next;
      });
    }
  }, [selected, byId, collapsed]);

  /* width */
  const [width, setWidth] = useState(readSideWidth);
  const [drag, setDrag] = useState(false);
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = width;
    let last = w0;
    setDrag(true);
    const move = (ev: PointerEvent) => {
      last = clampSide(w0 + ev.clientX - x0);
      setWidth(last);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setDrag(false);
      writeSideWidth(last);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const gripKey = (e: ReactKeyEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
    if (!d && e.key !== 'Home') return;
    e.preventDefault();
    const w = d ? clampSide(width + d) : SIDE_DEFAULT;
    setWidth(w);
    writeSideWidth(w);
  };

  const respond = (p: PermissionRequest, kind: 'allow_once' | 'reject_once') => {
    const opt = p.options.find((o) => o.kind === kind);
    if (!opt) return;
    api
      .call('permission.respond', { requestId: p.id, optionId: opt.id })
      .catch((e: Error) => toast(e.message, 'error'));
  };

  const rowItems = (s: SessionSummary, finished: SessionSummary[]): MenuItem[] => [
    s.archived
      ? { label: 'Unarchive', icon: 'undo', run: () => onUnarchive(s), testid: 'menu-unarchive' }
      : { label: 'Archive', icon: 'archive', run: () => onArchive(s), testid: 'menu-archive' },
    ...(finished.length > 0
      ? [
          {
            label: `Archive finished (${finished.length})`,
            icon: 'archive',
            run: () => onArchiveFinished(s, finished),
            testid: 'menu-archive-finished',
          },
        ]
      : []),
  ];

  /* ---- one row (a session at any depth) ---- */
  const renderRow = (
    t: Tree,
    s: SessionSummary,
    depth: number,
    inArchive: boolean,
    matchedAbove: boolean,
  ): ReactNode => {
    const kid = depth > 0;
    // A child is a sub-session (its own session, started through the hub) or a sub-agent (inside the parent's CLI).
    const ck = kid ? childKind(s) : undefined;
    const waiting = permSet.has(s.id);
    const perm = waiting ? perms.find((p) => p.sessionId === s.id) : undefined;
    const parent = s.parentId ? byId.get(s.parentId) : undefined;
    const all = t.kids.get(s.id) ?? [];
    const counts = inArchive
      ? {
          total: 0,
          active: 0,
          waiting: 0,
          stopping: 0,
          working: 0,
          needs: false,
          kinds: '',
          activeKinds: '',
          stoppingKinds: '',
        }
      : subCounts(t, s.id, permSet);
    const fin = inArchive || s.archived ? [] : finishedChildren(sessions, s.id);
    const finSet = new Set(fin.map((c) => c.id));
    const selInFin = fin.some((c) => c.id === selected || below(t, c.id).some((d) => d.id === selected));
    const finOpen = showFin.has(s.id) || selInFin || q !== '';
    const foldedKids = collapsed.has(s.id) && q === '';
    const selfMatch = matchesFilter(s, q);
    const shownKids = foldedKids
      ? []
      : all.filter((c) => {
          if (!inArchive && finSet.has(c.id) && !finOpen) return false;
          if (!q) return true;
          return selfMatch || matchedAbove || keeps(t, c, q);
        });
    const pa = inArchive ? null : parentActivity(s, counts);
    const tone: Tone = pa?.tone ?? toneOf(s, waiting);
    const sub = statusText(s, waiting, parent);
    // Across repositories an archived session says where it came from (live ones sit under their heading).
    if (s.archived && allScope) sub.text = `Archived · ${repoName.get(s.repoId) ?? 'unknown repository'}`;
    const last = s.recent?.at(-1);
    const cmdFmt = perm
      ? perm.detail.command
        ? { text: perm.detail.command, mono: true }
        : formatTool('other', perm.title)
      : last
        ? { text: last.title, mono: last.mono === true }
        : undefined;
    const cmdText = cmdFmt?.text;
    const cmdCls = cmdFmt?.mono ? ' mono' : '';
    const on = s.id === selected;
    const tag = agentLabel(s);
    const parts = agentParts(s);
    const showTag = !kid || !parent || agentLabel(parent) !== tag;
    const kind =
      s.agentType && !['general-purpose', 'Sub-agent'].includes(s.agentType) ? s.agentType : undefined;
    const title = [s.title, tags.get(s.id), kind].filter(Boolean).join(' · ');
    const ask = kid && perm && perm.detail.tool !== 'switch_mode' ? perm : undefined;
    const hist = on && kid ? (s.recent ?? []).slice(0, -1).reverse().slice(0, 4) : [];
    const more = on && kid ? Math.max(0, (s.toolCount ?? 0) - 1 - hist.length) : 0;
    const open = (x: number, y: number) => setMenu({ items: rowItems(s, fin), x, y, testid: 'session-menu' });

    const recent = s.recent ?? [];
    // Running or selected rows show their last two commands (current with a timer, then the one before with its outcome).
    const roomy = !s.archived && (tone === 'run' || tone === 'need' || on);
    const shown = perm ? [] : recent.slice(-(roomy ? 2 : 1)).reverse();
    const second = (() => {
      if (pa) return <span className={`sx-st ${pa.tone === 'need' ? 'need' : 'run'}`}>{pa.text}</span>;
      if (s.statusLine === 'stopping') return <span className="sx-st">{sub.text}</span>;
      const cmd = (c: (typeof recent)[number], i: number) => {
        const running = ['running', 'pending', 'awaiting-permission'].includes(c.status);
        const live = running && isLive(s);
        const cls = live ? ' now' : c.status === 'failed' ? ' bad' : c.status === 'completed' ? ' ok' : '';
        return (
          <span
            key={c.id}
            className={`sx-cmd${c.mono ? ' mono' : ''}${cls}${i > 0 ? ' prev' : ''}`}
            title={c.title}
          >
            <span className="tx">{c.title}</span>
            {live && <span className="el">{elapsedShort(c.at, now)}</span>}
          </span>
        );
      };
      if (perm && cmdText)
        return (
          <span className={`sx-cmd${cmdCls}`} title={cmdText}>
            <span className="tx">{cmdText}</span>
          </span>
        );
      if ((kid || tone === 'run') && shown.length > 0 && !s.archived) return <>{shown.map(cmd)}</>;
      return <span className={`sx-st ${sub.cls}`}>{sub.text}</span>;
    })();

    return (
      <div key={s.id} className="sx-node" role="none">
        <div
          className={`sx-row${kid ? ' kid' : ''}${on ? ' on' : ''}${s.archived ? ' arch' : ''}${tone ? ` t-${tone}` : s.archived ? '' : ' t-idle'}`}
          role="none"
        >
          <button
            type="button"
            role="treeitem"
            aria-level={depth + 1}
            aria-selected={on}
            aria-expanded={counts.total > 0 ? !foldedKids : undefined}
            className="sx"
            onClick={() => onSelect(s.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              open(e.clientX, e.clientY);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                const r = e.currentTarget.getBoundingClientRect();
                e.preventDefault();
                open(r.left + 24, r.bottom);
              } else if (e.key === 'Delete' && !e.metaKey && !e.ctrlKey && !e.altKey) {
                e.preventDefault();
                if (s.archived) onUnarchive(s);
                else onArchive(s);
              } else if (e.key === 'ArrowRight' && counts.total > 0 && foldedKids) {
                e.preventDefault();
                toggleCollapsed(s.id, false);
              } else if (e.key === 'ArrowLeft' && counts.total > 0 && !foldedKids) {
                e.preventDefault();
                toggleCollapsed(s.id, true);
              }
            }}
            aria-keyshortcuts="Delete"
            data-testid="session-row"
            data-archived={s.archived ? 'true' : undefined}
            data-child={kid ? 'true' : undefined}
          >
            <span className="sx-l1">
              {(!kid || ck === 'session') && <ProviderDot provider={s.provider} />}
              <span className="sx-t" title={title}>
                {s.title}
              </span>
              {showTag && (
                <span className="sx-ag" title={tag}>
                  <span>{parts.model}</span>
                  {parts.effort && <span className="e"> · {parts.effort}</span>}
                </span>
              )}
              <span className="sx-r">
                {tone && <i className={`sx-dot ${tone}`} />}
                {formatAgo(s.updatedAt, now)}
              </span>
            </span>
            <span className="sx-l2">{second}</span>
          </button>
          <span className="sx-acts">
            <button
              type="button"
              className="sx-ib"
              title={s.archived ? 'Unarchive' : 'Archive (Delete)'}
              aria-label={`${s.archived ? 'Unarchive' : 'Archive'} ${s.title}`}
              data-testid={s.archived ? 'session-unarchive' : 'session-archive'}
              onClick={() => (s.archived ? onUnarchive(s) : onArchive(s))}
            >
              <Icon name={s.archived ? 'undo' : 'archive'} size="s" />
            </button>
            <button
              type="button"
              className="sx-ib"
              title="More"
              aria-label={`More for ${s.title}`}
              aria-haspopup="menu"
              data-testid="session-more"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                open(r.left, r.bottom + 4);
              }}
            >
              <Icon name="more" size="s" />
            </button>
          </span>
          {counts.total > 0 && (
            <button
              type="button"
              className={`sx-count${counts.needs ? ' need' : counts.active > 0 ? ' act' : ''}`}
              title={countTitle(counts.active, counts.total, counts.kinds)}
              aria-label={`${foldedKids ? 'Expand' : 'Collapse'} children, ${countTitle(counts.active, counts.total, counts.kinds)}`}
              aria-expanded={!foldedKids}
              data-testid="subs-toggle"
              onClick={() => toggleCollapsed(s.id)}
            >
              <Icon name="cd" size="s" />
              <span data-testid="subs-count">
                {counts.active}/{counts.total}
              </span>
            </button>
          )}
          {ask && (
            <span className="sx-ask" data-testid="inline-ask">
              {ask.options.some((o) => o.kind === 'allow_once') && (
                <button type="button" className="go" onClick={() => respond(ask, 'allow_once')}>
                  Allow
                </button>
              )}
              {ask.options.some((o) => o.kind === 'reject_once') && (
                <button type="button" onClick={() => respond(ask, 'reject_once')}>
                  Deny
                </button>
              )}
              <button type="button" onClick={() => onSelect(s.id)}>
                Open
              </button>
            </span>
          )}
          {hist.length > 0 && (
            <div className="sx-hist" data-testid="child-history">
              {hist.map((h) => (
                <button
                  type="button"
                  key={h.id}
                  className={h.status === 'failed' ? 'bad' : ''}
                  onClick={() => onSelect(s.id)}
                  title={h.title}
                >
                  <span className="mk">{ICON_OF[h.status as keyof typeof ICON_OF] ?? '·'}</span>
                  <span className={`c${h.mono ? ' mono' : ''}`}>{h.title}</span>
                  <span className="a">{formatAgo(h.at, now)}</span>
                </button>
              ))}
              {more > 0 && (
                <button type="button" className="more" onClick={() => onSelect(s.id)}>
                  <span className="mk" />
                  <span className="c">{more} more · Open chat</span>
                </button>
              )}
            </div>
          )}
        </div>
        {(shownKids.length > 0 || (fin.length > 0 && !foldedKids && q === '')) && (
          // biome-ignore lint/a11y/useSemanticElements: tree group, not a form fieldset
          <div className="sx-kids" role="group">
            {shownKids.map((c) => renderRow(t, c, depth + 1, inArchive, selfMatch || matchedAbove))}
            {fin.length > 0 && !foldedKids && q === '' && (
              <div className="sx-fin" data-testid="finished-fold">
                <i className={`sx-dot ${fin.some((c) => c.state === 'error') ? 'bad' : 'done'}`} />
                <span className="n">{fin.length} finished</span>
                <span className="sp" />
                <button
                  type="button"
                  aria-expanded={finOpen}
                  data-testid="finished-toggle"
                  onClick={() =>
                    setShowFin((cur) => {
                      const next = new Set(cur);
                      if (next.has(s.id)) next.delete(s.id);
                      else next.add(s.id);
                      return next;
                    })
                  }
                >
                  {finOpen ? 'Hide' : 'Show'}
                </button>
                <button
                  type="button"
                  data-testid="archive-finished"
                  onClick={() => onArchiveFinished(s, fin)}
                >
                  Archive<span className="vh"> finished ({fin.length})</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  /** Does this session, or anything below it, match the filter? */
  function keeps(t: Tree, s: SessionSummary, text: string): boolean {
    return matchesFilter(s, text) || below(t, s.id).some((d) => matchesFilter(d, text));
  }

  const roots = tree.roots.filter((s) => !q || keeps(tree, s, q));
  const archRoots = archTree.roots.filter((s) => !q || keeps(archTree, s, q));

  const listKeys = (e: ReactKeyEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const el = e.target as HTMLElement;
    if (el.getAttribute('role') !== 'treeitem') return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const i = items.indexOf(el);
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : Math.min(items.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
    e.preventDefault();
    items[to]?.focus();
  };

  const plus = useRef<HTMLButtonElement>(null);
  const plusMenu = (x: number, y: number) =>
    setMenu({
      items: [
        { label: 'New session', icon: 'plus', run: onNew, testid: 'menu-new' },
        { label: 'Resume a CLI session…', icon: 'history', run: onResume, testid: 'menu-resume' },
      ],
      x,
      y,
      testid: 'new-menu',
    });
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const longPressed = useRef(false);

  /* The unsent new-session row. It belongs to the repository the window is in: inside that group in All scope. */
  const draftGroup = groups.some(({ g }) => g.repoId === repo?.id);
  const draftRow = draft && (
    <div className={`sx-row${draft.selected ? ' on' : ''}`} role="none">
      <button
        type="button"
        role="treeitem"
        aria-level={1}
        aria-selected={draft.selected}
        className="sx"
        onClick={onSelectDraft}
        data-testid="draft-row"
      >
        <span className="sx-l1">
          <ProviderDot provider={draft.provider} />
          <span className="sx-t dim">New session</span>
        </span>
        <span className="sx-l2">
          <span className="sx-st">Draft</span>
        </span>
      </button>
    </div>
  );

  const none = active.length === 0 && archived.length === 0 && !draft;
  return (
    <div className={`sx-wrap${drag ? ' drag' : ''}`} style={{ width }}>
      <aside className="panel side sx" data-testid="session-tree">
        <div className="sx-head">
          <button
            type="button"
            className="sx-h"
            data-testid="sidebar-title"
            title={allScope ? 'Show this repository ⌘⇧A' : 'Show all repositories ⌘⇧A'}
            onClick={() => setScope(allScope ? 'repo' : 'all')}
          >
            {allScope ? 'All repositories' : 'Sessions'}
            <Icon name="cd" size="s" />
          </button>
          <span className="sp" />
          <button
            ref={searchBtn}
            type="button"
            className={`sx-hb${filterOpen ? ' on' : ''}`}
            title="Filter sessions"
            aria-label="Filter sessions"
            aria-pressed={filterOpen}
            data-testid="session-search"
            onClick={() => (filterOpen ? closeFilter() : setFilterOpen(true))}
          >
            <Icon name="search" size="s" />
          </button>
          <button
            ref={plus}
            type="button"
            className="sx-hb"
            title="New session (⌘N) · right-click to resume a CLI session"
            aria-label="New session"
            aria-haspopup="menu"
            data-testid="new-session-btn"
            onClick={() => {
              if (longPressed.current) {
                longPressed.current = false;
                return;
              }
              onNew();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              plusMenu(e.clientX, e.clientY);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                const r = e.currentTarget.getBoundingClientRect();
                e.preventDefault();
                plusMenu(r.left, r.bottom + 4);
              }
            }}
            onPointerDown={(e) => {
              if (e.pointerType === 'mouse') return;
              const r = e.currentTarget.getBoundingClientRect();
              clearTimeout(press.current);
              press.current = setTimeout(() => {
                longPressed.current = true;
                plusMenu(r.left, r.bottom + 4);
              }, 500);
            }}
            onPointerUp={() => clearTimeout(press.current)}
            onPointerLeave={() => clearTimeout(press.current)}
          >
            <Icon name="plus" />
          </button>
        </div>
        {filterOpen && (
          <div className="sx-q">
            <Icon name="search" size="s" />
            <input
              // biome-ignore lint/a11y/noAutofocus: the user just asked to filter
              autoFocus
              value={query}
              placeholder="Filter by name or command"
              aria-label="Filter sessions"
              data-testid="session-filter"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeFilter();
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  document.querySelector<HTMLElement>('.sx-list [role="treeitem"]')?.focus();
                }
              }}
            />
          </div>
        )}
        <div className="sx-list" role="tree" aria-label="Sessions" onKeyDown={listKeys}>
          {draft && !(allScope && draftGroup) && draftRow}
          {none ? (
            <div className="sx-none">No sessions yet</div>
          ) : (
            <>
              {(allScope ? groups.length : roots.length) === 0 && !q && !draft && (
                <div className="sx-none">No active sessions</div>
              )}
              {q &&
                (allScope
                  ? groups.every(({ tree: t }) => !t.roots.some((r) => keeps(t, r, q)))
                  : roots.length === 0) &&
                archRoots.length === 0 && <div className="sx-none">Nothing matches</div>}
              {allScope
                ? groups.map(({ g, tree: t }) => {
                    const shown = t.roots.filter((r) => !q || keeps(t, r, q));
                    if (q && shown.length === 0) return null;
                    const folded = q === '' && isFolded(g, folds, { current: repo?.id, selected });
                    const sum = countsText(g);
                    return (
                      <div className="sx-rg" key={g.repoId} data-testid="repo-group">
                        <button
                          type="button"
                          className="sx-rgh"
                          aria-expanded={!folded}
                          title={`${g.name}: ${sum}`}
                          data-testid="repo-group-toggle"
                          onClick={() => toggleGroup(g.repoId, folded)}
                        >
                          <Icon name={folded ? 'cr' : 'cd'} size="s" />
                          <span className="n">{g.name}</span>
                          <span className="sp" />
                          {/* Counts only while folded: open, the rows say it themselves. */}
                          {folded && (
                            <span className="c" data-testid="repo-group-count">
                              {g.running > 0 && <span className="run">{g.running} running</span>}
                              {g.running > 0 && g.needs > 0 && ' · '}
                              {g.needs > 0 && <span className="need">{g.needs} needs you</span>}
                              {g.running === 0 && g.needs === 0 && sum}
                            </span>
                          )}
                        </button>
                        {g.repoId === repo?.id && draft && draftRow}
                        {!folded && shown.map((s) => renderRow(t, s, 0, false, false))}
                      </div>
                    );
                  })
                : roots.map((s) => renderRow(tree, s, 0, false, false))}
              {archived.length > 0 && (!q || archRoots.length > 0) && (
                <div className="sx-archived" data-testid="archived-group">
                  <button
                    type="button"
                    className="sx-archived-h"
                    aria-expanded={archivedShown || q !== ''}
                    aria-controls="archived-list"
                    onClick={() => setOpenArchived(!archivedShown)}
                    data-testid="archived-toggle"
                  >
                    <span>Archived · {archived.length}</span>
                    <Icon name={archivedShown || q ? 'cd' : 'cr'} size="s" />
                  </button>
                  {(archivedShown || q !== '') && (
                    // biome-ignore lint/a11y/useSemanticElements: tree group, not a form fieldset
                    <div id="archived-list" role="group">
                      {archRoots.map((s) => renderRow(archTree, s, 0, true, false))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {menu && <PopMenu menu={menu} onClose={closeMenu} />}
      </aside>
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable splitter, <hr> cannot take focus or the pointer */}
      <div
        className="sx-grip"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sessions panel"
        aria-valuemin={SIDE_MIN}
        aria-valuemax={SIDE_MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={gripKey}
        onDoubleClick={() => {
          setWidth(SIDE_DEFAULT);
          writeSideWidth(SIDE_DEFAULT);
        }}
        data-testid="session-grip"
      />
    </div>
  );
}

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
  return (
    <aside className="panel irail" data-testid="session-rail">
      <span className="btn icon ghost" title="Sessions">
        <Icon name="side" />
      </span>
      {rows.map(({ s, first, label }) => {
        const waiting = perms.some((p) => p.sessionId === s.id);
        return (
          <button
            type="button"
            key={s.id}
            className={`ib${s.id === selected ? ' on' : ''}${first ? ' rs' : ''}`}
            title={label ? `${label} · ${s.title}` : s.title}
            onClick={() => onSelect(s.id)}
          >
            <Avatar provider={s.provider} />
            <span className={`dot ${waiting ? 'wait' : stateDot(s.state)}`} />
          </button>
        );
      })}
      <span className="sp" />
      <button type="button" className="btn icon ghost" title="New session" onClick={onNew}>
        <Icon name="plus" />
      </button>
    </aside>
  );
}

/**
 * Sessions that share a title (two "Permission kinds", a handoff) get a short tag made of what differs
 * among them: the agent, then the worktree, and "#2", "#3" (start order) where that still collides.
 */
export function sameTitleTags(sessions: SessionSummary[]): Map<string, string> {
  const out = new Map<string, string>();
  const groups = new Map<string, SessionSummary[]>();
  for (const s of sessions) {
    const k = s.title.trim().toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const agent = (s: SessionSummary) => PROVIDERS[s.provider].label;
  const wt = (s: SessionSummary) => s.worktreePath.split(/[\\/]/).pop() ?? '';
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const parts = [agent, wt].filter((f) => new Set(g.map(f)).size > 1);
    const base = new Map(g.map((s) => [s.id, parts.map((f) => f(s)).join(' · ')]));
    const seen = new Map<string, number>();
    for (const s of g) {
      const b = base.get(s.id) ?? '';
      const n = (seen.get(b) ?? 0) + 1;
      seen.set(b, n);
      const tag = n > 1 ? [b, `#${n}`].filter(Boolean).join(' ') : b;
      if (tag) out.set(s.id, tag);
    }
  }
  return out;
}
