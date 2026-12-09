// biome-ignore-all lint/a11y/useSemanticElements: tree rows hold nested controls (stage checkbox, folder action), so they are not native buttons
import { APP_NAME } from '@aieditor/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { allDirIds, ancestorIds, buildTree, rollup, type TreeNode, visibleRows } from './tree.ts';

/* ------------------------------------------------------------------ shared pieces */

export type TreeCmd = 'expand' | 'collapse';
export const CMD_EVENT = `${APP_NAME}:tree-cmd`;
/** Expand all / Collapse all from the sidebar toolbar: every tree on screen listens. */
export const sendTreeCmd = (cmd: TreeCmd) =>
  window.dispatchEvent(new CustomEvent<TreeCmd>(CMD_EVENT, { detail: cmd }));

/** Pixels of indent per level (12); capped so deep paths never push the name out of the panel. */
export const indent = (depth: number) => `calc(var(--s2) + ${Math.min(depth, 10)} * 12px)`;

/**
 * Which folders are open, remembered per repository. Only the folders that differ from the default
 * are stored, so a new folder appearing in the repo simply follows the default.
 */
export function useTreeState(scope: string, defaultOpen: boolean) {
  const { repo } = useApp();
  const key = `${APP_NAME}.tree.${repo?.id ?? '-'}.${scope}`;
  const read = useCallback((): Set<string> => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem(key) ?? '[]'));
    } catch {
      return new Set<string>();
    }
  }, [key]);
  const [flipped, setFlipped] = useState<Set<string>>(read);
  const seen = useRef(key);
  useEffect(() => {
    if (seen.current === key) return;
    seen.current = key;
    setFlipped(read());
  }, [key, read]);

  const isOpen = useCallback((id: string) => defaultOpen !== flipped.has(id), [defaultOpen, flipped]);
  const setOpen = useCallback(
    (ids: string[], open: boolean) =>
      setFlipped((prev) => {
        const n = new Set(prev);
        for (const id of ids) {
          if (open === defaultOpen) n.delete(id);
          else n.add(id);
        }
        try {
          localStorage.setItem(key, JSON.stringify([...n]));
        } catch {
          /* private mode: the state just isn't remembered */
        }
        return n;
      }),
    [defaultOpen, key],
  );
  return { isOpen, setOpen };
}

/** ↑↓ Home End move, → opens / steps into, ← closes / steps to the parent, Enter activates. */
export function onTreeKeys(e: React.KeyboardEvent<HTMLElement>, opts: { follow?: boolean } = {}) {
  if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const row = e.target as HTMLElement;
  if (!row.matches?.('[data-tree-row]')) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-tree-row]')];
  const i = rows.indexOf(row);
  const go = (r: HTMLElement | undefined) => {
    e.preventDefault();
    if (!r) return;
    r.focus();
    r.scrollIntoView({ block: 'nearest' });
    // "Quick look" lists (Preview) open each file as the focus passes over it.
    if (opts.follow && r.dataset.treeKind === 'file') r.click();
  };
  const isDir = row.dataset.treeKind === 'dir';
  const open = row.dataset.treeOpen === 'true';
  switch (e.key) {
    case 'ArrowDown':
      return go(rows[i + 1]);
    case 'ArrowUp':
      return go(rows[i - 1]);
    case 'Home':
      return go(rows[0]);
    case 'End':
      return go(rows[rows.length - 1]);
    case 'ArrowRight':
      if (!isDir) return;
      if (!open) {
        e.preventDefault();
        return row.click();
      }
      return go(rows[i + 1]);
    case 'ArrowLeft': {
      if (isDir && open) {
        e.preventDefault();
        return row.click();
      }
      const parent = row.dataset.treeParent;
      return parent ? go(rows.find((r) => r.dataset.treeId === parent)) : undefined;
    }
    case 'Enter':
      e.preventDefault();
      return row.click();
  }
}

/** Count + coloured dots for the files below a folder. */
export function Badge({ roll, total }: { roll: Array<[string, number]>; total: number }) {
  const names: Record<string, string> = { M: 'modified', A: 'added', D: 'deleted' };
  const title = roll.map(([c, n]) => `${n} ${names[c] ?? 'other'}`).join(', ');
  return (
    <span className="tbadge" title={title}>
      {total}
      {roll.map(([c]) => (
        <i key={c} className={c} />
      ))}
    </span>
  );
}

export function FolderRow({
  id,
  name,
  depth,
  parent,
  open,
  tab,
  badge,
  action,
  onToggle,
  onMenu,
}: {
  id: string;
  name: string;
  depth: number;
  parent: string | null;
  open: boolean;
  tab: boolean;
  badge?: ReactNode;
  action?: { label: string; title: string; run: () => void } | undefined;
  onToggle: () => void;
  onMenu?: ((x: number, y: number) => void) | undefined;
}) {
  return (
    <div
      className="frow dirrow"
      role="treeitem"
      aria-expanded={open}
      aria-level={depth + 1}
      tabIndex={tab ? 0 : -1}
      style={{ paddingLeft: indent(depth) }}
      title={id}
      data-tree-row
      data-tree-kind="dir"
      data-tree-id={id}
      data-tree-open={open}
      data-tree-parent={parent ?? undefined}
      data-testid="dir-row"
      onClick={onToggle}
      onContextMenu={(e) => {
        if (!onMenu) return;
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          const r = e.currentTarget.getBoundingClientRect();
          e.preventDefault();
          onMenu?.(r.left + 24, r.bottom);
        } else if ((e.key === 's' || e.key === 'S') && action && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          action.run();
        }
      }}
    >
      <span className="chev">
        <Icon name={open ? 'cd' : 'cr'} size="s" />
      </span>
      <Icon name="folder" size="s" />
      <span className="nm mono">{name}</span>
      {badge}
      {action && (
        <button
          type="button"
          className="btn sm ghost hov dir-act"
          tabIndex={-1}
          title={action.title}
          onClick={(e) => {
            e.stopPropagation();
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export interface MenuItem {
  label: string;
  run: () => void;
}

/** Right-click menu rendered in the app window so side panels never clip it. */
export function TreeMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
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
  const left = Math.max(8, Math.min(x - h.left, h.width - 208));
  const top = Math.max(8, Math.min(y - h.top, h.height - 16 - items.length * 32));
  return createPortal(
    <div ref={ref} className="pop" style={{ left, top, width: 200 }} role="menu" data-testid="tree-menu">
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          className="it"
          onClick={() => {
            onClose();
            it.run();
          }}
        >
          <span className="nm">{it.label}</span>
        </button>
      ))}
    </div>,
    host,
  );
}

/* ------------------------------------------------------------------ eager tree (changed files) */

export interface FolderAction<T> {
  label: string;
  title: string;
  run: (files: T[]) => void;
}

export function FileTree<T extends { path: string }>({
  scope,
  items,
  cls,
  selectedPath,
  forceOpen = false,
  keys = true,
  dots = true,
  renderFile,
  folderAction,
}: {
  scope: string;
  items: readonly T[];
  /** Status class (M / A / D / …) of a file, for the folder roll-up. */
  cls: (item: T) => string;
  selectedPath: string | null;
  /** Show every folder open (a filter is active). */
  forceOpen?: boolean;
  /** Handle ↑↓←→ here; false when a parent list does it (Preview). */
  keys?: boolean;
  /** Colour dots in the folder badge. */
  dots?: boolean;
  renderFile: (item: T, o: { depth: number; parent: string | null; tab: boolean }) => ReactNode;
  folderAction?: FolderAction<T>;
}) {
  const ts = useTreeState(scope, true);
  const isOpen = useCallback((id: string) => forceOpen || ts.isOpen(id), [forceOpen, ts]);
  const tree = useMemo(() => buildTree(items), [items]);
  const rows = useMemo(() => visibleRows(tree, isOpen), [tree, isOpen]);
  const box = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    node: Extract<TreeNode<T>, { kind: 'dir' }>;
  } | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const ids = allDirIds(tree);
      ts.setOpen(ids, (e as CustomEvent<TreeCmd>).detail === 'expand');
    };
    window.addEventListener(CMD_EVENT, on);
    return () => window.removeEventListener(CMD_EVENT, on);
  }, [tree, ts]);

  // Show the open file: unfold its folders once per selection (the user can still fold them after).
  const revealed = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reveal only when the selection or the file set changes
  useEffect(() => {
    if (!selectedPath) {
      revealed.current = null;
      return;
    }
    if (revealed.current === selectedPath || !items.some((i) => i.path === selectedPath)) return;
    revealed.current = selectedPath;
    const anc = ancestorIds(tree, selectedPath);
    if (anc.length > 0) ts.setOpen(anc, true);
    requestAnimationFrame(() =>
      box.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }),
    );
  }, [selectedPath, tree]);

  const tabId =
    (focusId && rows.some((r) => r.node.id === focusId) ? focusId : null) ??
    (selectedPath && rows.some((r) => r.node.id === selectedPath) ? selectedPath : null) ??
    rows[0]?.node.id ??
    null;

  return (
    <div
      ref={box}
      role="tree"
      className="ftree"
      onKeyDown={keys ? (e) => onTreeKeys(e) : undefined}
      onFocus={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tree-id]')?.dataset.treeId;
        if (id) setFocusId(id);
      }}
    >
      {rows.map(({ node, depth, parent }) => {
        if (node.kind === 'file') {
          return (
            <div key={node.id} className="trow">
              {renderFile(node.item, { depth, parent, tab: node.id === tabId })}
            </div>
          );
        }
        const act = folderAction
          ? {
              label: folderAction.label,
              title: `${folderAction.title} (${node.files.length} file${node.files.length === 1 ? '' : 's'}) — S`,
              run: () => folderAction.run(node.files),
            }
          : undefined;
        return (
          <div key={node.id} className="trow">
            <FolderRow
              id={node.id}
              name={node.name}
              depth={depth}
              parent={parent}
              open={isOpen(node.id)}
              tab={node.id === tabId}
              badge={<Badge roll={dots ? rollup(node.files, cls) : []} total={node.files.length} />}
              action={act}
              onToggle={() => ts.setOpen([node.id], !isOpen(node.id))}
              onMenu={(x, y) => setMenu({ x, y, node })}
            />
          </div>
        );
      })}
      {menu && (
        <TreeMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...(folderAction
              ? [{ label: folderAction.title, run: () => folderAction.run(menu.node.files) }]
              : []),
            {
              label: 'Expand all inside',
              run: () => ts.setOpen([menu.node.id, ...allDirIds(menu.node.children)], true),
            },
            {
              label: 'Collapse all inside',
              run: () => ts.setOpen([menu.node.id, ...allDirIds(menu.node.children)], false),
            },
            { label: 'Copy path', run: () => void navigator.clipboard?.writeText(menu.node.id) },
          ]}
        />
      )}
    </div>
  );
}
