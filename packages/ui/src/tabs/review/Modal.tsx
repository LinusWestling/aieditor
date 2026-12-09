// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import { type ReactNode, useEffect } from 'react';
import { Icon } from '../../design/Icon.tsx';

/** Checkbox in the wireframe look (`.chk`), keyboard operable. */
export function Chk({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      className={`chk${on ? ' on' : ''}`}
      style={{ background: on ? undefined : 'transparent' }}
      onClick={() => onChange(!on)}
    />
  );
}

/** Centered dialog on the veil (cr-discard, cr-stash, cr-merge). Escape or a click outside closes it. */
export function Modal({
  title,
  glyph,
  danger,
  width = 520,
  onClose,
  children,
  footer,
  closeButton,
}: {
  title: ReactNode;
  glyph?: string;
  danger?: boolean;
  width?: number;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  closeButton?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="veil"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      data-testid="modal"
      role="dialog"
      aria-label={typeof title === 'string' ? title : undefined}
    >
      <div className="modal" style={{ width }}>
        <div className="hd">
          {glyph &&
            (danger ? (
              <div className="glyph bad" style={{ width: 36, height: 36, borderRadius: 11 }}>
                <Icon name={glyph} />
              </div>
            ) : (
              <Icon name={glyph} />
            ))}
          <span className="ttl">{title}</span>
          {closeButton && (
            <>
              <span className="sp" />
              <button type="button" className="btn icon sm ghost" onClick={onClose} title="Close">
                <Icon name="x" size="s" />
              </button>
            </>
          )}
        </div>
        <div className="bd">{children}</div>
        {footer && <div className="ft">{footer}</div>}
      </div>
    </div>
  );
}
