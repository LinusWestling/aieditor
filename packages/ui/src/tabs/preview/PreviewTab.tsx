// biome-ignore-all lint/a11y/useSemanticElements: rows hold nested content, they are not native buttons
import type { PreviewItem } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { useEvent, useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { DevServerPane } from './DevServerPane.tsx';
import { FileViewer } from './FileViewer.tsx';
import { OutputsFeed } from './OutputsFeed.tsx';

type View = { t: 'outputs' } | { t: 'dev' } | { t: 'file'; item: PreviewItem };

const KIND_ICON: Record<string, string> = {
  pdf: 'pdf',
  image: 'image',
  svg: 'shape',
  csv: 'table',
  video: 'video',
  audio: 'audio',
  markdown: 'file',
  office: 'file',
  html: 'globe',
};
const KIND_TAG = (p: string) => (p.split('.').pop() ?? '').toUpperCase();

/** Preview tab: file list + agent outputs feed + viewers + dev server (W6). */
/** Arrow keys move through the file list and open each item; Enter/Space open the focused one. */
function navRows(e: React.KeyboardEvent<HTMLElement>) {
  const t = e.target as HTMLElement;
  if (!t.matches('[data-navrow]')) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    t.click();
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-navrow]')];
  const n = rows[rows.indexOf(t) + (e.key === 'ArrowDown' ? 1 : -1)];
  if (n) {
    e.preventDefault();
    n.focus();
    n.click();
    n.focus();
  }
}

export function PreviewTab() {
  const { repo } = useApp();
  const list = useRpc('preview.list', repo ? { repoId: repo.id } : null);
  const states = useRpc('devserver.state', repo ? { repoId: repo.id } : null);
  const [view, setView] = useState<View>({ t: 'outputs' });
  const [find, setFind] = useState('');
  const [live, setLive] = useState<PreviewItem[]>([]);
  useEvent('preview.output', (i) => {
    if (i.repoId === repo?.id) setLive((cur) => [i, ...cur.filter((x) => x.id !== i.id)]);
  });
  useEvent('devserver.state', () => states.reload());

  const items = useMemo(() => {
    const byId = new Map<string, PreviewItem>();
    for (const i of [...live, ...(list.data ?? [])]) if (!byId.has(i.id)) byId.set(i.id, i);
    return [...byId.values()];
  }, [live, list.data]);
  const outputs = items.filter((i) => i.origin === 'agent-output').sort((a, b) => b.mtimeMs - a.mtimeMs);
  const files = items.filter((i) => !find || i.path.toLowerCase().includes(find.toLowerCase()));
  const groups = useMemo(() => {
    const g = new Map<string, PreviewItem[]>();
    for (const i of files) {
      const dir = i.path.includes('/') ? i.path.slice(0, i.path.lastIndexOf('/')) : 'root';
      g.set(dir, [...(g.get(dir) ?? []), i]);
    }
    return [...g.entries()].sort(([a], [b]) => (a === 'root' ? 1 : b === 'root' ? -1 : a.localeCompare(b)));
  }, [files]);
  const running = states.data?.some((s) => s.status === 'running') ?? false;
  const crashed = states.data?.some((s) => s.status === 'crashed') ?? false;

  if (!repo)
    return (
      <section className="panel grow" data-testid="preview-tab">
        <div className="empty t2">Open a repository to preview its files.</div>
      </section>
    );

  return (
    <>
      <aside className="panel side" data-testid="preview-tab">
        <div className="ph">
          <label className="in grow" style={{ height: 30 }}>
            <Icon name="search" size="s" />
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find a file…"
              style={{ all: 'unset', flex: 1, minWidth: 0, fontSize: 'var(--t-sm)' }}
            />
          </label>
        </div>
        <div className="fill" style={{ overflow: 'auto' }}>
          <div className="list" onKeyDown={navRows}>
            <div
              className={`frow${view.t === 'outputs' ? ' on' : ''}`}
              onClick={() => setView({ t: 'outputs' })}
              data-testid="nav-outputs"
              role="button"
              tabIndex={0}
              data-navrow
            >
              <Icon name="agent" size="s" />
              <b className="nm">Agent outputs</b>
              {outputs.length > 0 && <span className="badge ac">{outputs.length}</span>}
            </div>
            <div
              className={`frow${view.t === 'dev' ? ' on' : ''}`}
              onClick={() => setView({ t: 'dev' })}
              data-testid="nav-dev"
              role="button"
              tabIndex={0}
              data-navrow
            >
              <Icon name="globe" size="s" />
              <b className="nm">Dev server</b>
              <span className={`dot ${running ? 'run' : crashed ? 'err' : 'done'}`} />
            </div>
            {list.loading && !list.data && (
              <div className="t3 xs" style={{ padding: 'var(--s3)' }}>
                Loading files…
              </div>
            )}
            {groups.map(([dir, its]) => (
              <div key={dir}>
                <div className="dirh">
                  <Icon name="folder" size="s" />
                  {dir}
                </div>
                {its.map((i) => (
                  <div
                    key={i.id}
                    className={`frow${view.t === 'file' && view.item.id === i.id ? ' on' : ''}`}
                    onClick={() => setView({ t: 'file', item: i })}
                    data-testid="file-row"
                    role="button"
                    tabIndex={0}
                    data-navrow
                  >
                    <Icon name={KIND_ICON[i.kind] ?? 'file'} size="s" />
                    <span className="nm">{i.path.split('/').pop()}</span>
                    <span className="t3 xs">{KIND_TAG(i.path)}</span>
                  </div>
                ))}
              </div>
            ))}
            {!list.loading && files.length === 0 && (
              <div className="empty t3 sm" style={{ padding: 'var(--s4)' }}>
                {find ? 'No files match.' : 'No previewable files in this repository yet.'}
              </div>
            )}
          </div>
        </div>
      </aside>
      {view.t === 'outputs' ? (
        <OutputsFeed
          items={outputs}
          sessionName={(id) => id.slice(0, 8)}
          open={(i) => setView({ t: 'file', item: i })}
        />
      ) : view.t === 'dev' ? (
        <DevServerPane />
      ) : (
        <FileViewer key={view.item.id} item={view.item} />
      )}
    </>
  );
}
