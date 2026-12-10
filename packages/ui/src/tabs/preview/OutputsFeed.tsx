// biome-ignore-all lint/a11y/useSemanticElements: cards hold nested content, they are not native buttons
import type { PreviewItem } from '@aieditor/shared';
import { useMemo, useState } from 'react';
import { Segmented } from '../../design/controls.tsx';
import { Icon } from '../../design/Icon.tsx';
import { Empty } from '../../design/layout.tsx';
import { useSignedUrl } from '../../domains/preview/useSignedUrl.ts';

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
  return url ? <img src={url} alt="" className="pv-thumb-img" /> : null;
}

function Thumb({ item }: { item: PreviewItem }) {
  if (item.kind === 'image' || item.kind === 'svg') return <ImageThumb item={item} />;
  return (
    <div className="stack t3 pv-thumb-kind">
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
    <section className="panel grow rel" data-testid="preview-outputs">
      <div className="ph">
        <b>Agent outputs</b>
        <span className="sp" />
        <Segmented
          value={scope}
          onChange={(v) => {
            setScope(v);
            if (v === 'session') setSid(sid ?? sessions[0] ?? null);
          }}
          ariaLabel="Sessions"
          options={[
            { value: 'all', label: 'All sessions' },
            { value: 'session', label: 'This session' },
          ]}
        />
      </div>
      <div className="fill pv-scroll">
        {shown.length === 0 ? (
          <Empty icon="agent">
            <div className="t2">Files agents create or mention show up here on their own.</div>
          </Empty>
        ) : (
          <div className="pv-outputs">
            {shown.map((i) => (
              <div
                key={i.id}
                className="card"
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
                <div className="stack pv-output-meta">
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
