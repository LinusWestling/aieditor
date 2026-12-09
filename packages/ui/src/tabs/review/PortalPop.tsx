import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A popover anchored to a button but rendered in the app window, so side panels (which clip their
 * content) never cut it off. Closes on outside click and Escape.
 */
export function PortalPop({
  anchor,
  width,
  align = 'left',
  onClose,
  children,
  testId,
}: {
  anchor: HTMLElement | null;
  width: number;
  align?: 'left' | 'right';
  onClose: () => void;
  children: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const host = document.querySelector('.win.app') as HTMLElement | null;

  useLayoutEffect(() => {
    if (!anchor || !host) return;
    const a = anchor.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const left = align === 'left' ? a.left - h.left : a.right - h.left - width;
    setPos({ left: Math.max(8, Math.min(left, h.width - width - 8)), top: a.bottom - h.top + 6 });
  }, [anchor, host, width, align]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [anchor, onClose]);

  if (!host || !pos) return null;
  return createPortal(
    <div ref={ref} className="pop" style={{ left: pos.left, top: pos.top, width }} data-testid={testId}>
      {children}
    </div>,
    host,
  );
}
