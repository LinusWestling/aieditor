import type { ReactNode } from 'react';

/** Bottom sheet over an unblurred veil (phone). A tap on the veil closes it. */
export function Sheet({
  children,
  onClose,
  gap = 'var(--s3)',
  testId,
}: {
  children: ReactNode;
  onClose: () => void;
  gap?: string;
  testId?: string;
}) {
  return (
    <>
      <div className="veil sheet-backdrop" onClick={onClose} aria-hidden />
      <div className="sheet" style={{ gap }} data-testid={testId}>
        {children}
      </div>
    </>
  );
}
