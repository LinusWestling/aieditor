import type { DiffHunk, DiffLine, GitDiffFile } from '@aieditor/shared';
import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { highlight } from './highlight.tsx';

export type DiffLayout = 'split' | 'uni';
/** Which hunk actions to offer: unstaged (stage / discard), staged (unstage) or none (read-only). */
export type HunkMode = 'unstaged' | 'staged' | 'none';

const MAX_LINES = 4000;

function hunkTitle(h: DiffHunk): string {
  const ctx = /^@@ [^@]+@@ ?(.*)$/.exec(h.header)?.[1] ?? '';
  return `@@ −${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@ ${ctx}`.trim();
}

const mark = (k: DiffLine['kind']) => (k === 'add' ? '+' : k === 'del' ? '−' : '');

function Ln({ l, no, cls }: { l: DiffLine | null; no?: number | undefined; cls?: string }) {
  if (!l) {
    return (
      <div className="ln nil">
        <i />
        <s />
        <span>{' '}</span>
      </div>
    );
  }
  return (
    <div className={`ln ${cls ?? (l.kind === 'context' ? '' : l.kind)}`}>
      <i>{no ?? ''}</i>
      <s>{mark(l.kind)}</s>
      <span>{l.kind === 'meta' ? <em style={{ opacity: 0.7 }}>{l.text}</em> : highlight(l.text)}</span>
    </div>
  );
}

/** Pair deletions with additions so split view lines up (blank "nil" rows fill the shorter side). */
export function pairLines(lines: DiffLine[]): Array<[DiffLine | null, DiffLine | null]> {
  const rows: Array<[DiffLine | null, DiffLine | null]> = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i] as DiffLine;
    if (l.kind === 'context') {
      rows.push([l, l]);
      i++;
    } else if (l.kind === 'meta') {
      i++;
    } else {
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];
      while (i < lines.length && (lines[i] as DiffLine).kind === 'del') dels.push(lines[i++] as DiffLine);
      while (i < lines.length && (lines[i] as DiffLine).kind === 'add') adds.push(lines[i++] as DiffLine);
      if (dels.length === 0 && adds.length === 0) i++;
      for (let k = 0; k < Math.max(dels.length, adds.length); k++)
        rows.push([dels[k] ?? null, adds[k] ?? null]);
    }
  }
  return rows;
}

export interface HunkHandlers {
  onStage?: (hunk: DiffHunk) => void;
  onUnstage?: (hunk: DiffHunk) => void;
  onDiscard?: (hunk: DiffHunk) => void;
}

function HunkBar({ h, mode, on }: { h: DiffHunk; mode: HunkMode; on: HunkHandlers }) {
  return (
    <div className="hunk" data-testid="hunk-bar">
      <span className="ell">{hunkTitle(h)}</span>
      <span className="sp" />
      {mode === 'staged' && (
        <>
          <span className="chip ac" style={{ height: 20 }}>
            <Icon name="check" size="s" />
            staged
          </span>
          <button type="button" className="btn sm ghost hov" onClick={() => on.onUnstage?.(h)}>
            Unstage hunk
          </button>
        </>
      )}
      {mode === 'unstaged' && (
        <>
          <button type="button" className="btn sm ghost hov" onClick={() => on.onDiscard?.(h)}>
            Discard…
          </button>
          <button type="button" className="btn sm hov" onClick={() => on.onStage?.(h)}>
            Stage hunk
          </button>
        </>
      )}
    </div>
  );
}

export function DiffView({
  file,
  layout,
  mode,
  handlers,
  leftLabel = 'base',
  rightLabel = 'working tree',
}: {
  file: GitDiffFile;
  layout: DiffLayout;
  mode: HunkMode;
  handlers: HunkHandlers;
  leftLabel?: string;
  rightLabel?: string;
}) {
  const [all, setAll] = useState(false);
  if (file.binary) {
    return (
      <div className="empty t3 sm" data-testid="diff-binary">
        Binary file {file.status === 'untracked' ? 'not tracked yet' : 'changed'}: no text diff.
      </div>
    );
  }
  if (file.hunks.length === 0) {
    return (
      <div className="empty t3 sm" data-testid="diff-empty">
        {file.status === 'renamed'
          ? `Renamed from ${file.oldPath ?? '?'}, no content changes.`
          : 'No textual changes.'}
      </div>
    );
  }
  let budget = all ? Number.POSITIVE_INFINITY : MAX_LINES;
  let truncated = false;
  const shown: DiffHunk[] = [];
  for (const h of file.hunks) {
    if (budget <= 0) {
      truncated = true;
      break;
    }
    shown.push(h);
    budget -= h.lines.length;
  }
  return (
    <div data-testid="diff-view" data-layout={layout}>
      {layout === 'split' && (
        <div className="split xs t3" style={{ borderBottom: '1px solid var(--line)' }}>
          <div style={{ padding: '6px 12px' }}>{leftLabel}</div>
          <div style={{ padding: '6px 12px' }}>{rightLabel}</div>
        </div>
      )}
      {shown.map((h) => (
        <div key={h.id}>
          <HunkBar h={h} mode={file.status === 'untracked' ? 'none' : mode} on={handlers} />
          {layout === 'split' ? (
            <div className="split">
              {(() => {
                const rows = pairLines(h.lines);
                return (
                  <>
                    <div className="code">
                      {rows.map(([a], i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: stable row order
                        <Ln key={i} l={a} no={a?.oldNo} />
                      ))}
                    </div>
                    <div className="code">
                      {rows.map(([, b], i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: stable row order
                        <Ln key={i} l={b} no={b?.newNo} />
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : (
            <div className="code">
              {h.lines.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: stable row order
                <Ln key={i} l={l} no={l.kind === 'del' ? l.oldNo : (l.newNo ?? l.oldNo)} />
              ))}
            </div>
          )}
        </div>
      ))}
      {truncated && (
        <div className="row" style={{ padding: 'var(--s3)', justifyContent: 'center' }}>
          <button type="button" className="btn sm" onClick={() => setAll(true)}>
            Large diff: show all {file.hunks.reduce((n, h) => n + h.lines.length, 0)} lines
          </button>
        </div>
      )}
    </div>
  );
}
