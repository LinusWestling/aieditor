// biome-ignore-all lint/a11y/useSemanticElements: cards hold nested content, they are not native buttons
import type { PreviewItem } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useSignedUrl } from './useSignedUrl.ts';

const ago = (ms: number) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min`
      : m < 1440
        ? `${Math.round(m / 60)} h`
        : `${Math.round(m / 1440)} d`;
};
const ICON: Record<string, string> = {
  pdf: 'pdf',
  image: 'image',
  svg: 'shape',
  csv: 'table',
  video: 'video',
  audio: 'audio',
  office: 'file',
  markdown: 'file',
  html: 'globe',
};

function ImageThumb({ item }: { item: PreviewItem }) {
  const { url } = useSignedUrl(item.repoId, item.path);
  return url ? (
    <img src={url} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
  ) : null;
}

function Thumb({ item }: { item: PreviewItem }) {
  if (item.kind === 'image' || item.kind === 'svg') return <ImageThumb item={item} />;
  return (
    <div className="stack t3" style={{ alignItems: 'center', gap: 6 }}>
      <Icon name={ICON[item.kind] ?? 'file'} size="l" />
      <span className="mono xs">{item.path.split('.').pop()?.toUpperCase()}</span>
    </div>
  );
}

/** pv-outputs: files agents wrote, newest first, with the session that made them. */
export function OutputsFeed({
  items,
  sessionName,
  open,
}: {
  items: PreviewItem[];
  sessionName: (id: string) => string;
  open: (i: PreviewItem) => void;
}) {
  const [scope, setScope] = useState<'all' | 'session'>('all');
  const sessions = useMemo(
    () => [...new Set(items.map((i) => i.sessionId).filter(Boolean))] as string[],
    [items],
  );
  const [sid, setSid] = useState<string | null>(null);
  const shown = items.filter((i) => scope === 'all' || i.sessionId === (sid ?? sessions[0]));
  return (
    <section className="panel grow" style={{ position: 'relative' }} data-testid="preview-outputs">
      <div className="ph">
        <b>Agent outputs</b>
        <span className="sp" />
        <span className="seg">
          <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            All sessions
          </button>
          <button
            type="button"
            className={scope === 'session' ? 'on' : ''}
            onClick={() => {
              setScope('session');
              setSid(sid ?? sessions[0] ?? null);
            }}
          >
            This session
          </button>
        </span>
      </div>
      <div className="fill" style={{ overflow: 'auto' }}>
        {shown.length === 0 ? (
          <div className="empty">
            <div className="glyph">
              <Icon name="agent" />
            </div>
            <div className="t2">Files agents create or mention show up here on their own.</div>
          </div>
        ) : (
          <div
            style={{
              padding: 'var(--s5)',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gridAutoRows: 'min-content',
              gap: 'var(--s4)',
            }}
          >
            {shown.map((i) => (
              <div
                key={i.id}
                className="card"
                style={{ overflow: 'hidden', cursor: 'pointer' }}
                onClick={() => open(i)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  open(i);
                }}
                role="button"
                tabIndex={0}
                data-testid="output-card"
              >
                <div className="thumb">
                  <Thumb item={i} />
                </div>
                <div className="stack" style={{ padding: 'var(--s3)', gap: 4 }}>
                  <b className="mono sm ell">{i.path}</b>
                  <div className="row t3 xs">
                    <span className="ell">
                      {i.sessionId ? sessionName(i.sessionId) : 'file'} · {ago(i.mtimeMs)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
