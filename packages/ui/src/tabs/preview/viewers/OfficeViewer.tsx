import DOMPurify from 'dompurify';
import { useEffect, useState } from 'react';
import { useFetched } from '../useSignedUrl.ts';
import { Grid, GridFilter } from './Grid.tsx';
import type { ViewerProps } from './types.ts';

/**
 * Office files render locally, read-only and approximately (decision: lightweight converters,
 * no LibreOffice, no upload): DOCX via mammoth (sanitised HTML), XLSX as grids with sheet tabs,
 * PPTX as an outline of slide text. Anything else falls back to the Open externally button.
 */
export function OfficeViewer({ item, url, setTools }: ViewerProps) {
  const ext = item.path.split('.').pop()?.toLowerCase();
  const bytes = useFetched<ArrayBuffer>(url, 'buffer');
  const [html, setHtml] = useState<string>();
  const [sheets, setSheets] = useState<{ name: string; rows: string[][] }[]>();
  const [slides, setSlides] = useState<string[][]>();
  const [sheet, setSheet] = useState(0);
  const [filter, setFilter] = useState('');
  const [err, setErr] = useState<string>();

  useEffect(() => {
    const buf = bytes.data;
    if (!buf) return;
    let live = true;
    (async () => {
      if (ext === 'docx') {
        const mammoth = await import('mammoth');
        const r = await mammoth.convertToHtml({ arrayBuffer: buf });
        if (live) setHtml(DOMPurify.sanitize(r.value, { USE_PROFILES: { html: true } }));
      } else if (ext === 'xlsx') {
        const { readXlsx } = await import('./office.ts');
        const s = await readXlsx(buf);
        if (live) setSheets(s);
      } else if (ext === 'pptx') {
        const { readPptx } = await import('./office.ts');
        const s = await readPptx(buf);
        if (live) setSlides(s);
      } else setErr('This Office format is not supported. Use Open externally.');
    })().catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [bytes.data, ext]);

  useEffect(() => {
    setTools(
      <>
        {sheets && <GridFilter value={filter} onChange={setFilter} />}
        <span className="chip">approximate layout</span>
      </>,
    );
  }, [sheets, filter, setTools]);

  if (err || bytes.error)
    return <div className="empty t2">Could not render this file: {err ?? bytes.error}</div>;
  if (sheets)
    return (
      <>
        <div
          className="row"
          style={{ padding: 'var(--s2) var(--s4)', borderBottom: '1px solid var(--line)' }}
        >
          <span className="seg">
            {sheets.map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: sheets are positional
              <button type="button" key={i} className={i === sheet ? 'on' : ''} onClick={() => setSheet(i)}>
                {s.name}
              </button>
            ))}
          </span>
        </div>
        <Grid rows={sheets[sheet]?.rows ?? []} filter={filter} />
      </>
    );
  if (slides)
    return (
      <div className="fill" style={{ overflow: 'auto', padding: 'var(--s6)' }} data-testid="pv-office">
        <div className="stack" style={{ width: 'min(640px, 100%)', margin: '0 auto', gap: 'var(--s4)' }}>
          {slides.map((s, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: slides are positional
            <div key={i} className="paper" style={{ padding: 28, fontFamily: 'var(--font)' }}>
              <div className="t3 xs" style={{ color: '#6a7080' }}>
                Slide {i + 1}
              </div>
              <h2 style={{ marginTop: 6 }}>{s[0] ?? '(empty slide)'}</h2>
              {s.slice(1).map((line, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
                <p key={j}>{line}</p>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  if (html === undefined) return <div className="empty t3">Rendering…</div>;
  return (
    <div className="fill" style={{ overflow: 'auto', padding: 'var(--s6)' }}>
      <div
        className="paper"
        data-testid="pv-office"
        style={{ width: 'min(680px, 100%)', margin: '0 auto', fontFamily: 'var(--font)' }}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by DOMPurify above
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
