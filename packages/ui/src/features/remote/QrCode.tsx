import { useMemo } from 'react';
import { encodeQr, qrPath } from './qr.ts';

/** The pairing QR: it only opens the install page (no token, no code in it). */
export function QrCode({ text, size = 176 }: { text: string; size?: number }) {
  const { d, view } = useMemo(() => qrPath(encodeQr(text)), [text]);
  return (
    <svg
      className="qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${view} ${view}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code for ${text}`}
      data-qr={text}
    >
      <rect width={view} height={view} fill="#fff" />
      <path d={d} fill="#0b0d12" />
    </svg>
  );
}
