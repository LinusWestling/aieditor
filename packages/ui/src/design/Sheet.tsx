import type {ReactNode} from 'react';

export function Sheet({children, onClose, gap, testId}: {children:ReactNode; onClose:()=>void; gap?:string; testId?:string}) {
  return <>
    <div className="veil sheet-backdrop" onClick={onClose} aria-hidden />
    <div className="sheet" style={{gap}} data-testid={testId}>{children}</div>
  </>;
}
