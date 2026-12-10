import JSZip from 'jszip';

/** Excel: sheets as string grids (values as shown, formulas not evaluated: cached values only). */
export async function readXlsx(buf: ArrayBuffer): Promise<{ name: string; rows: string[][] }[]> {
  const zip = await JSZip.loadAsync(buf);
  const xml = async (p: string) => {
    const f = zip.file(p);
    return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
  };
  const shared: string[] = [];
  const ss = await xml('xl/sharedStrings.xml');
  if (ss)
    for (const si of Array.from(ss.getElementsByTagName('si')))
      shared.push(
        Array.from(si.getElementsByTagName('t'))
          .map((t) => t.textContent ?? '')
          .join(''),
      );
  const wb = await xml('xl/workbook.xml');
  const rels = await xml('xl/_rels/workbook.xml.rels');
  const target = new Map<string, string>();
  for (const r of Array.from(rels?.getElementsByTagName('Relationship') ?? []))
    target.set(r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '');
  const out: { name: string; rows: string[][] }[] = [];
  for (const s of Array.from(wb?.getElementsByTagName('sheet') ?? [])) {
    const rid =
      s.getAttribute('r:id') ??
      s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ??
      '';
    const rel = target.get(rid);
    if (!rel) continue;
    const doc = await xml(`xl/${rel.replace(/^\/?(xl\/)?/, '')}`);
    if (!doc) continue;
    const rows: string[][] = [];
    for (const row of Array.from(doc.getElementsByTagName('row'))) {
      const cells: string[] = [];
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const col = colIndex(c.getAttribute('r') ?? '');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const type = c.getAttribute('t');
        cells[col] =
          type === 's'
            ? (shared[Number(v)] ?? '')
            : type === 'inlineStr'
              ? (c.getElementsByTagName('t')[0]?.textContent ?? '')
              : v;
      }
      rows.push(Array.from(cells, (x) => x ?? ''));
      if (rows.length > 5000) break;
    }
    out.push({ name: s.getAttribute('name') ?? `Sheet ${out.length + 1}`, rows });
  }
  return out;
}

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref.replace(/[0-9]/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
};

/** PowerPoint: slide titles and text, in order. Layout and images are not rendered. */
export async function readPptx(buf: ArrayBuffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));
  const slides: string[][] = [];
  for (const n of names) {
    const doc = new DOMParser().parseFromString(
      await (zip.file(n) as JSZip.JSZipObject).async('string'),
      'application/xml',
    );
    slides.push(
      Array.from(doc.getElementsByTagName('a:p'))
        .map((p) =>
          Array.from(p.getElementsByTagName('a:t'))
            .map((t) => t.textContent ?? '')
            .join(''),
        )
        .filter(Boolean),
    );
  }
  return slides;
}
