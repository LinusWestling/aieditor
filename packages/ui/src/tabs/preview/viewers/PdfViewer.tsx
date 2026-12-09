import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import { useFetched } from '../useSignedUrl.ts';
import type { ViewerProps } from './types.ts';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** pdf.js (lazy-loaded). Pages render to canvases; text is extracted for search. Read-only. */
export function PdfViewer({ url, setTools }: ViewerProps) {
  const bytes = useFetched<ArrayBuffer>(url, 'buffer');
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [err, setErr] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<number[]>([]);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const buf = bytes.data;
    if (!buf) return;
    let live = true;
    let loaded: { destroy(): Promise<void> } | null = null;
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      const task = pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) });
      loaded = task;
      const d = await task.promise;
      if (live) setDoc(d);
    })().catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
      void loaded?.destroy();
    };
  }, [bytes.data]);

  // Render every page at the current zoom into its canvas (lazy: only when scrolled near).
  useEffect(() => {
    if (!doc || !host.current) return;
    const el = host.current;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const slot = en.target as HTMLElement;
          const n = Number(slot.dataset.page);
          if (en.isIntersecting) {
            if (slot.dataset.zoom !== String(zoom)) {
              slot.dataset.zoom = String(zoom);
              void doc.getPage(n).then(async (pg) => {
                if (cancelled) return;
                const vp = pg.getViewport({ scale: zoom * (window.devicePixelRatio || 1) * 1.2 });
                const canvas = slot.querySelector('canvas') as HTMLCanvasElement;
                canvas.width = vp.width;
                canvas.height = vp.height;
                canvas.style.width = `${vp.width / (window.devicePixelRatio || 1)}px`;
                canvas.style.height = `${vp.height / (window.devicePixelRatio || 1)}px`;
                const ctx2d = canvas.getContext('2d');
                if (ctx2d) await pg.render({ canvasContext: ctx2d, canvas, viewport: vp }).promise;
              });
            }
          }
        }
      },
      { root: el, threshold: [0, 0.4, 0.8], rootMargin: '400px 0px' },
    );
    for (const slot of el.querySelectorAll('[data-page]')) io.observe(slot);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [doc, zoom]);

  const goto = useCallback(
    (n: number) => host.current?.querySelector(`[data-page="${n}"]`)?.scrollIntoView({ block: 'start' }),
    [],
  );
  const runSearch = useCallback(
    async (q: string) => {
      setQuery(q);
      if (!doc || !q.trim()) return setHits([]);
      const found: number[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const text = (await (await doc.getPage(i)).getTextContent()).items
          .map((t) => ('str' in t ? t.str : ''))
          .join(' ');
        if (text.toLowerCase().includes(q.toLowerCase())) found.push(i);
      }
      setHits(found);
      if (found[0]) goto(found[0]);
    },
    [doc, goto],
  );

  useEffect(() => {
    setTools(
      <>
        <span className="t3 xs">{doc ? `page ${page} of ${doc.numPages}` : ''}</span>
        <span className="seg">
          <button type="button" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] ?? z)}>
            −
          </button>
          <span className="on">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] ?? z)}
          >
            +
          </button>
        </span>
        {searching ? (
          <label className="in" style={{ width: 190, height: 26, minHeight: 26 }}>
            <Icon name="search" size="s" />
            <input
              // biome-ignore lint/a11y/noAutofocus: opened by the user's click on the search button
              autoFocus
              value={query}
              onChange={(e) => void runSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hits.length)
                  goto(hits[(hits.indexOf(page) + 1) % hits.length] ?? hits[0] ?? 1);
              }}
              placeholder="Find in PDF…"
              style={{ all: 'unset', flex: 1, minWidth: 0, fontSize: 'var(--t-xs)' }}
            />
            <span className="t3 xs">{query ? `${hits.length} pages` : ''}</span>
          </label>
        ) : (
          <button
            type="button"
            className="btn icon sm ghost"
            title="Search"
            onClick={() => setSearching(true)}
          >
            <Icon name="search" size="s" />
          </button>
        )}
      </>,
    );
  }, [doc, page, zoom, searching, query, hits, setTools, goto, runSearch]);

  if (err || bytes.error)
    return <div className="empty t2">Could not open this PDF: {err ?? bytes.error}</div>;
  if (!doc) return <div className="empty t3">Loading PDF…</div>;
  return (
    <div
      className="fill"
      ref={host}
      style={{ overflow: 'auto', padding: 'var(--s5)' }}
      data-testid="pv-pdf"
      onScroll={(e) => {
        const top = e.currentTarget.getBoundingClientRect().top;
        for (const slot of e.currentTarget.querySelectorAll<HTMLElement>('[data-page]')) {
          if (slot.getBoundingClientRect().bottom > top + 80) return setPage(Number(slot.dataset.page));
        }
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--s4)' }}>
        {Array.from({ length: doc.numPages }, (_, i) => i + 1).map((n) => (
          <div
            key={n}
            data-page={n}
            style={{
              background: '#fff',
              boxShadow: '0 2px 6px #0003, 0 24px 50px -20px #0007',
              minHeight: 200,
              minWidth: 300,
            }}
          >
            <canvas style={{ display: 'block' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
