/** Where floating boxes go inside the app window (`.win.app`), in its own coordinates. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

const MARGIN = 8;

/** Below an anchor, left- or right-aligned to it, kept inside the host horizontally. */
export function belowAnchor(anchor: Box, host: Box, width: number, align: 'left' | 'right' = 'left') {
  const left = align === 'left' ? anchor.left - host.left : anchor.right - host.left - width;
  return {
    left: Math.max(MARGIN, Math.min(left, host.width - width - MARGIN)),
    top: anchor.bottom - host.top + 6,
  };
}

/** At a screen point (context menu), kept inside the host; `height` is the box's expected height. */
export function atPoint(x: number, y: number, host: Box, width: number, height: number) {
  return {
    left: Math.max(MARGIN, Math.min(x - host.left, host.width - width - MARGIN)),
    top: Math.max(MARGIN, Math.min(y - host.top, host.height - height)),
  };
}
