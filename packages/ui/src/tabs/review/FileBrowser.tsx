// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import type { FileEntry } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/** Plain file tree for opening any file in the light editor (fs.list, lazy per folder). */
export function FileBrowser({
  selected,
  onOpen,
}: {
  selected: string | null;
  onOpen: (path: string) => void;
}) {
  const { api, repo } = useApp();
  const [dirs, setDirs] = useState<Record<string, FileEntry[]>>({});
  const [open, setOpen] = useState<Set<string>>(new Set(['']));
  const [err, setErr] = useState<string | undefined>();

  const load = useCallback(
    async (dir: string) => {
      if (!repo) return;
      try {
        const list = await api.call('fs.list', { repoId: repo.id, dir });
        setDirs((d) => ({ ...d, [dir]: list }));
      } catch (e) {
        setErr((e as Error).message);
      }
    },
    [api, repo],
  );
  useEffect(() => {
    setDirs({});
    void load('');
  }, [load]);

  const toggle = (p: string) => {
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(p)) n.delete(p);
      else {
        n.add(p);
        if (!dirs[p]) void load(p);
      }
      return n;
    });
  };

  const render = (dir: string, depth: number): React.ReactNode =>
    (dirs[dir] ?? []).map((e) =>
      e.type === 'dir' ? (
        <div key={e.path}>
          <div
            className="frow"
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => toggle(e.path)}
            onKeyDown={(ev) => ev.key === 'Enter' && toggle(e.path)}
            role="button"
            tabIndex={0}
          >
            <Icon name={open.has(e.path) ? 'cd' : 'cr'} size="s" />
            <Icon name="folder" size="s" />
            <span className="nm">{e.name}</span>
          </div>
          {open.has(e.path) && render(e.path, depth + 1)}
        </div>
      ) : (
        <div
          key={e.path}
          className={`frow${selected === e.path ? ' on' : ''}`}
          style={{ paddingLeft: 8 + depth * 12 + 18 }}
          onClick={() => e.type === 'file' && onOpen(e.path)}
          onKeyDown={(ev) => ev.key === 'Enter' && e.type === 'file' && onOpen(e.path)}
          role="button"
          tabIndex={0}
          data-testid="browse-file"
        >
          <span className="nm mono">{e.name}</span>
        </div>
      ),
    );

  return (
    <div data-testid="file-browser">
      {err && <div className="bad-t sm">{err}</div>}
      {render('', 0)}
    </div>
  );
}
