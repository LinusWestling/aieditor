// biome-ignore-all lint/a11y/useSemanticElements: wireframe rows and checkboxes hold nested controls, so they are not native buttons/inputs
import { type ReactNode, useEffect, useRef } from 'react';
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
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Keyboard: focus moves into the dialog (first field, else the first footer button: the safe one),
  // Tab stays inside it, and focus goes back to what opened it on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = box.current;
    const focusable = () =>
      [
        ...(el?.querySelectorAll<HTMLElement>(
          'button,input,textarea,select,[tabindex]:not([tabindex="-1"])',
        ) ?? []),
      ].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null);
    const start =
      el?.querySelector<HTMLElement>('[data-autofocus]') ??
      el?.querySelector<HTMLElement>('input,textarea,select') ??
      el?.querySelector<HTMLElement>('.ft button:not(:disabled)') ??
      focusable()[0];
    start?.focus();
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const f = focusable();
      if (f.length === 0) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      if (!el?.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <div
      className="veil"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      data-testid="modal"
      role="dialog"
      aria-label={typeof title === 'string' ? title : undefined}
    >
      <div className="modal" style={{ width }} ref={box}>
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
