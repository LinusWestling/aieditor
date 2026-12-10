import { usePopover } from '../../design/hooks/usePopover.ts';
import { Icon } from '../../design/Icon.tsx';
import { Popover } from '../../design/Popover.tsx';
import { baseName } from '../../domains/git/logic.ts';
import type { ReviewItem, Selection } from './selection.ts';

/** File pill for narrow windows (sh-narrow-review): the file tree collapses into this popover. */
export function FilePill({
  items,
  sel,
  onSelect,
}: {
  items: readonly ReviewItem[];
  sel: Selection | null;
  onSelect: (s: Selection) => void;
}) {
  const pop = usePopover<HTMLSpanElement>();
  const i = items.findIndex((x) => x.path === sel?.path);
  const cur = items[i];
  return (
    <span ref={pop.ref} className="rel">
      <button
        type="button"
        className="pill review-file-pill review-pill"
        onClick={pop.toggle}
        data-testid="file-pill"
      >
        {cur && <span className={`gst ${cur.cls}`}>{cur.letter}</span>}
        <span className="mono sm ell">{sel ? baseName(sel.path) : 'No file'}</span>
        <span className="t3 xs">
          {i + 1} of {items.length}
        </span>
        <Icon name="cd" size="s" />
      </button>
      {pop.open && (
        <Popover width={320} maxHeight={360}>
          {items.map((x) => (
            <button
              type="button"
              key={x.path}
              className={`it${x.path === sel?.path ? ' on' : ''}`}
              onClick={() => {
                onSelect({ path: x.path, side: x.side });
                pop.setOpen(false);
              }}
            >
              <span className={`gst ${x.cls}`}>{x.letter}</span>
              <span className="mono sm ell">{x.path}</span>
              <span className="sp" />
              <span className="t3 xs">{x.side === 'staged' ? 'staged' : ''}</span>
            </button>
          ))}
        </Popover>
      )}
    </span>
  );
}
