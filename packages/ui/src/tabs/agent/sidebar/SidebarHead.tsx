import { useEffect, useRef } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import type { SidebarState } from './useSidebarState.ts';

/** The sidebar's title row (scope switch, filter, new session) and, when open, the filter field. */
export function SidebarHead({
  allScope,
  onScope,
  filter,
  onNew,
  onPlusMenu,
}: {
  allScope: boolean;
  onScope: () => void;
  filter: SidebarState['filter'];
  onNew: () => void;
  /** The + button's menu (new / resume) at a screen point: right-click, the menu key or a long press. */
  onPlusMenu: (x: number, y: number) => void;
}) {
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const longPressed = useRef(false);
  useEffect(() => () => clearTimeout(press.current), []);

  return (
    <>
      <div className="sx-head">
        <button
          type="button"
          className="sx-h"
          data-testid="sidebar-title"
          title={allScope ? 'Show this repository ⌘⇧A' : 'Show all repositories ⌘⇧A'}
          onClick={onScope}
        >
          {allScope ? 'All repositories' : 'Sessions'}
          <Icon name="cd" size="s" />
        </button>
        <span className="sp" />
        <button
          ref={filter.searchBtn}
          type="button"
          className={`sx-hb${filter.open ? ' on' : ''}`}
          title="Filter sessions"
          aria-label="Filter sessions"
          aria-pressed={filter.open}
          data-testid="session-search"
          onClick={() => (filter.open ? filter.close() : filter.setOpen(true))}
        >
          <Icon name="search" size="s" />
        </button>
        <button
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
            onPlusMenu(e.clientX, e.clientY);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
              const r = e.currentTarget.getBoundingClientRect();
              e.preventDefault();
              onPlusMenu(r.left, r.bottom + 4);
            }
          }}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse') return;
            const r = e.currentTarget.getBoundingClientRect();
            clearTimeout(press.current);
            press.current = setTimeout(() => {
              longPressed.current = true;
              onPlusMenu(r.left, r.bottom + 4);
            }, 500);
          }}
          onPointerUp={() => clearTimeout(press.current)}
          onPointerLeave={() => clearTimeout(press.current)}
        >
          <Icon name="plus" />
        </button>
      </div>
      {filter.open && (
        <div className="sx-q">
          <Icon name="search" size="s" />
          <input
            // biome-ignore lint/a11y/noAutofocus: the user just asked to filter
            autoFocus
            value={filter.query}
            placeholder="Filter by name or command"
            aria-label="Filter sessions"
            data-testid="session-filter"
            onChange={(e) => filter.setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                filter.close();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                document.querySelector<HTMLElement>('.sx-list [role="treeitem"]')?.focus();
              }
            }}
          />
        </div>
      )}
    </>
  );
}
