import { useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/** Preview tab (W6 owns this folder). Scaffold: outputs list wired to preview.list + empty viewer (pv-outputs). */
export function PreviewTab() {
  const { repo } = useApp();
  const items = useRpc('preview.list', repo ? { repoId: repo.id } : null);
  return (
    <>
      <aside className="panel side">
        <div className="ph">
          <span className="cap">Outputs</span>
        </div>
        <div className="fill">
          {(items.data ?? []).length === 0 ? (
            <div className="empty t3 sm">Agent outputs show up here.</div>
          ) : (
            <div className="list">
              {items.data?.map((i) => (
                <div key={i.id} className="frow">
                  <Icon name="file" size="s" />
                  <span className="ell">{i.path}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
      <section className="panel grow" style={{ position: 'relative' }} data-testid="preview-tab">
        <div className="empty">
          <div className="glyph">
            <Icon name="eye" />
          </div>
          <div className="t2">PDFs, images, Markdown, Office, media and the live dev server open here.</div>
        </div>
      </section>
    </>
  );
}
