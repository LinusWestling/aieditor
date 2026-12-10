import type { CSSProperties, ReactNode } from 'react';
import { highlight } from '../../domains/git/highlight.tsx';

/** A few lines of one side of a conflict, the conflicting ones marked. */
export function Snippet({
  lines,
  first,
  mark,
}: {
  lines: Array<{ text: string; hit: boolean }>;
  first: number;
  mark: '+' | '';
}) {
  return (
    <div className="code" data-testid="snippet">
      {lines.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static snippet
        <div key={i} className={`ln ${l.hit ? 'add' : ''}`}>
          <i>{first + i}</i>
          <s>{l.hit ? mark : ''}</s>
          <span>{highlight(l.text)}</span>
        </div>
      ))}
    </div>
  );
}

/** One column of the resolver: a header row (title, actions), then its content. */
export function Col({
  title,
  acts,
  mid,
  place,
  children,
}: {
  title: ReactNode;
  acts?: ReactNode;
  mid?: boolean;
  /** Grid placement overrides (stacked layout on narrow windows). */
  place?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div className={`col cf-col${mid ? ' mid' : ''}`} style={place}>
      <div className="ph">
        {title}
        <span className="sp" />
        {acts}
      </div>
      <div className="fill">{children}</div>
    </div>
  );
}
