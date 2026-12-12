import type { SessionSummary } from '@aieditor/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePref } from '../../../design/hooks/usePref.ts';
import {
  ARCHIVED_FOLDED,
  type ArchivedFold,
  archivedFoldOnSelect,
  archivedFoldOnToggle,
} from '../../../domains/sessions/logic.ts';
import { readRepoFolds, writeRepoFolds } from '../scope.ts';
import { COLLAPSED_KEY, parseCollapsed } from './layout.ts';

/**
 * What the user opened and closed in the sessions sidebar: folded repository groups and folded parents
 * (both kept across restarts), unfolded "finished" groups, the archived section and the filter.
 */
export function useSidebarState(selected: string | null, byId: ReadonlyMap<string, SessionSummary>) {
  /* repository groups in All scope (choice kept per repo) */
  const [folds, setFolds] = useState(readRepoFolds);
  const toggleGroup = (id: string, folded: boolean) =>
    setFolds((cur) => {
      const next = { ...cur, [id]: !folded };
      writeRepoFolds(next);
      return next;
    });

  /* folded parents (persisted per session) */
  const [rawCollapsed, setRawCollapsed] = usePref(COLLAPSED_KEY, '[]');
  const collapsed = useMemo(() => parseCollapsed(rawCollapsed), [rawCollapsed]);
  const writeCollapsed = (next: ReadonlySet<string>) => setRawCollapsed(JSON.stringify([...next]));
  const toggleCollapsed = (id: string, to?: boolean) => {
    const next = new Set(collapsed);
    if (to ?? !next.has(id)) next.add(id);
    else next.delete(id);
    writeCollapsed(next);
  };
  // A selected sub-session must not hide inside a folded parent.
  // biome-ignore lint/correctness/useExhaustiveDependencies: writeCollapsed is rebuilt every render; collapsed covers it
  useEffect(() => {
    if (!selected) return;
    const open: string[] = [];
    for (let s = byId.get(selected); s?.parentId; s = byId.get(s.parentId)) open.push(s.parentId);
    if (!open.some((id) => collapsed.has(id))) return;
    const next = new Set(collapsed);
    for (const id of open) next.delete(id);
    writeCollapsed(next);
  }, [selected, byId, collapsed]);

  /* unfolded "finished" groups, per parent */
  const [showFin, setShowFin] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFinished = (id: string) =>
    setShowFin((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /* archived section: the user's choice, revealed once per newly selected archived session */
  const [fold, setFold] = useState<ArchivedFold>(ARCHIVED_FOLDED);
  const selectedInGroup = selected !== null && byId.get(selected)?.archived === true ? selected : null;
  useEffect(() => {
    setFold((f) => archivedFoldOnSelect(f, selectedInGroup));
  }, [selectedInGroup]);
  const toggleArchived = () => setFold((f) => archivedFoldOnToggle(f, selectedInGroup));
  /** Archived sessions ticked for deletion; null when not selecting. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const togglePick = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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

  return {
    folds,
    toggleGroup,
    collapsed,
    toggleCollapsed,
    showFin,
    toggleFinished,
    /** The Archived group shows its rows; the heading toggles it whatever is selected. */
    archivedOpen: fold.open,
    toggleArchived,
    picked,
    setPicked,
    togglePick,
    filter: { open: filterOpen, setOpen: setFilterOpen, query, setQuery, close: closeFilter, searchBtn },
    /** The active filter text, lower-cased; '' when the filter is closed or empty. */
    q,
  };
}

export type SidebarState = ReturnType<typeof useSidebarState>;
