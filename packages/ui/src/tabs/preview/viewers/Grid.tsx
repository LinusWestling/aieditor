import { useMemo, useState } from 'react';
import { Icon } from '../../../design/Icon.tsx';
import { compareCells } from './csv.ts';

const MAX_ROWS = 2000;

/** Read-only sortable, filterable grid shared by CSV and XLSX. First row is the header. */
export function Grid({ rows, filter }: { rows: string[][]; filter: string }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const header = rows[0] ?? [];
  const body = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let r = rows.slice(1).map((cells, i) => ({ cells, n: i + 1 }));
    if (q) r = r.filter((x) => x.cells.some((c) => c.toLowerCase().includes(q)));
    if (sort)
      r = [...r].sort((a, b) => sort.dir * compareCells(a.cells[sort.col] ?? '', b.cells[sort.col] ?? ''));
    return r;
  }, [rows, filter, sort]);
  const cols = Math.max(header.length, ...rows.slice(1, 50).map((r) => r.length));
  return (
    <div className="fill" style={{ overflow: 'auto' }}>
      <table className="tbl mono" style={{ fontSize: 'var(--t-sm)' }} data-testid="pv-grid">
        <thead>
          <tr>
            <th style={{ width: 44 }}>#</th>
            {Array.from({ length: cols }, (_, c) => (
              <th
                // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                key={c}
                style={{ cursor: 'pointer', userSelect: 'none' }}
                onClick={() =>
                  setSort((s) =>
                    s?.col === c ? (s.dir === 1 ? { col: c, dir: -1 } : null) : { col: c, dir: 1 },
                  )
                }
              >
                {header[c] ?? ''}{' '}
                {sort?.col === c ? (
                  <span className="acc">{sort.dir === 1 ? '↑' : '↓'}</span>
                ) : (
                  <Icon name="cd" size="s" />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.slice(0, MAX_ROWS).map((r) => (
            <tr key={r.n}>
              <td className="t3">{r.n}</td>
              {Array.from({ length: cols }, (_, c) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                <td key={c}>{r.cells[c] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.length > MAX_ROWS && (
        <div className="t3 xs" style={{ padding: 'var(--s3)' }}>
          Showing the first {MAX_ROWS} of {body.length} rows.
        </div>
      )}
    </div>
  );
}

export function GridFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="in" style={{ width: 170, height: 26, minHeight: 26 }}>
      <Icon name="search" size="s" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter rows…"
        style={{ all: 'unset', flex: 1, minWidth: 0, fontSize: 'var(--t-xs)' }}
      />
    </label>
  );
}
