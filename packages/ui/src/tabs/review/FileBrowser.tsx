// biome-ignore-all lint/a11y/useSemanticElements: tree rows are not native buttons
import type { FileEntry } from '@aieditor/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CMD_EVENT,
  FolderRow,
  indent,
  onTreeKeys,
  type TreeCmd,
  useTreeState,
} from '../../domains/git/FileTree.tsx';
import { useApp } from '../../state/app.tsx';

interface Row {
  kind: 'dir' | 'file';
  id: string;
  name: string;
  depth: number;
  parent: string | null;
  open: boolean;
}

/**
 * Every file in the repository as an IDE-style tree (fs.list, one call per visible folder): folders
 * fold, single-folder chains are compacted, open folders are remembered per repo and the open file
 * is revealed.
 */
export function FileBrowser({
  selected,
  onOpen,
}: {
  selected: string | null;
  onOpen: (path: string) => void;
}) {
  const { api, repo } = useApp();
  const [dirs, setDirs] = useState<Record<string, FileEntry[]>>({});
  const [err, setErr] = useState<string | undefined>();
  const [focusId, setFocusId] = useState<string | null>(null);
  const ts = useTreeState('files', false);
  const asked = useRef(new Set<string>());
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(
    async (dir: string) => {
      if (!repo || asked.current.has(dir)) return;
      asked.current.add(dir);
      try {
        const list = await api.call('fs.list', { repoId: repo.id, dir });
        setDirs((d) => ({ ...d, [dir]: list }));
      } catch (e) {
        asked.current.delete(dir);
        setErr((e as Error).message);
      }
    },
    [api, repo],
  );
  useEffect(() => {
    setDirs({});
    asked.current = new Set();
    void load('');
  }, [load]);

  // Rows that are on screen, with single-child folder chains merged into one row.
  const { rows, need } = useMemo(() => {
    const out: Row[] = [];
    const need: string[] = [];
    const walk = (dir: string, depth: number, parent: string | null) => {
      for (const e of dirs[dir] ?? []) {
        if (e.type !== 'dir') {
          out.push({ kind: 'file', id: e.path, name: e.name, depth, parent, open: false });
          continue;
        }
        let end = e.path;
        let name = e.name;
        for (;;) {
          const kids = dirs[end];
          if (!kids) {
            need.push(end);
            break;
          }
          const only = kids.length === 1 ? kids[0] : undefined;
          if (only?.type !== 'dir') break;
          end = only.path;
          name = `${name}/${only.name}`;
        }
        const open = ts.isOpen(e.path);
        out.push({ kind: 'dir', id: e.path, name, depth, parent, open });
        if (open) walk(end, depth + 1, e.path);
      }
    };
    walk('', 0, null);
    return { rows: out, need };
  }, [dirs, ts]);

  // Folders on screen are read so a chain like src/tabs/agent can show as one row.
  useEffect(() => {
    for (const d of need) void load(d);
  }, [need, load]);

  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<TreeCmd>).detail === 'collapse')
        ts.setOpen(Object.keys(dirs).filter(Boolean), false);
    };
    window.addEventListener(CMD_EVENT, on);
    return () => window.removeEventListener(CMD_EVENT, on);
  }, [dirs, ts]);

  // Reveal the open file: open and read every folder above it, once per selection.
  const revealed = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the selection triggers a reveal
  useEffect(() => {
    if (!selected || revealed.current === selected) return;
    revealed.current = selected;
    const parts = selected.split('/');
    const anc: string[] = [];
    for (let i = 1; i < parts.length; i++) anc.push(parts.slice(0, i).join('/'));
    if (anc.length === 0) return;
    ts.setOpen(anc, true);
    for (const a of anc) void load(a);
    setTimeout(
      () => box.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' }),
      150,
    );
  }, [selected, load]);

  const tabId =
    (focusId && rows.some((r) => r.id === focusId) ? focusId : null) ??
    (selected && rows.some((r) => r.id === selected) ? selected : null) ??
    rows[0]?.id ??
    null;

  return (
    <div
      ref={box}
      role="tree"
      className="ftree"
      data-testid="file-browser"
      onKeyDown={(e) => onTreeKeys(e)}
      onFocus={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tree-id]')?.dataset.treeId;
        if (id) setFocusId(id);
      }}
    >
      {err && <div className="bad-t sm">{err}</div>}
      {rows.map((r) =>
        r.kind === 'dir' ? (
          <FolderRow
            key={r.id}
            id={r.id}
            name={r.name}
            depth={r.depth}
            parent={r.parent}
            open={r.open}
            tab={r.id === tabId}
            onToggle={() => ts.setOpen([r.id], !r.open)}
          />
        ) : (
          <div
            key={r.id}
            className={`frow${selected === r.id ? ' on' : ''}`}
            role="treeitem"
            tabIndex={r.id === tabId ? 0 : -1}
            style={{ paddingLeft: indent(r.depth) }}
            title={r.id}
            aria-current={selected === r.id ? 'true' : undefined}
            aria-level={r.depth + 1}
            data-tree-row
            data-tree-kind="file"
            data-tree-id={r.id}
            data-tree-parent={r.parent ?? undefined}
            data-testid="browse-file"
            onClick={() => onOpen(r.id)}
          >
            <span className="nm mono">{r.name}</span>
          </div>
        ),
      )}
    </div>
  );
}
