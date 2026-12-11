import type { ReactNode } from 'react';

/** Bottom sheet over an unblurred veil (phone). A tap on the veil closes it; `tall` fills most of the screen. */
export function Sheet({
  children,
  onClose,
  gap = 'var(--s3)',
  tall,
  testId,
}: {
  children: ReactNode;
  onClose: () => void;
  gap?: string;
  tall?: boolean;
  testId?: string;
}) {
  return (
    <>
      <div className="veil sheet-backdrop" onClick={onClose} aria-hidden />
      <div className={tall ? 'sheet tall' : 'sheet'} style={{ gap }} data-testid={testId}>
        {children}
      </div>
    </>
  );
}
