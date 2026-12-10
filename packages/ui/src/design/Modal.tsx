import { type ReactNode, useId } from 'react';
import { IconButton } from './controls.tsx';
import { Icon } from './Icon.tsx';
import { Glyph } from './layout.tsx';
import { useEscape } from './hooks/useEscape.ts';

export function Modal({ title, glyph, tone, size='m', danger, width, onClose, children, footer, closeButton, testId='modal' }: {
  title:ReactNode; glyph?:string; tone?:'default'|'danger'; size?:'s'|'m'|'l'|'xl'; danger?:boolean; width?:number;
  onClose:()=>void; children:ReactNode; footer?:ReactNode; closeButton?:boolean; testId?:string;
}) {
  useEscape(onClose);
  const titleId = useId();
  return <div className="veil" onMouseDown={e=>e.target===e.currentTarget && onClose()} data-testid={testId} role="dialog" aria-modal="true" aria-labelledby={titleId}>
    <div className={`modal ${size}`} style={width===undefined ? undefined : {width}}>
      <div className="hd">
        {glyph && (danger || tone==='danger' ? <Glyph icon={glyph} tone="bad" size="l"/> : <Icon name={glyph}/>)}
        <span className="ttl" id={titleId}>{title}</span>
        {closeButton && <><span className="sp"/><IconButton icon="x" size="s" ghost label="Close" onClick={onClose}/></>}
      </div>
      <div className="bd">{children}</div>
      {footer && <div className="ft">{footer}</div>}
    </div>
  </div>;
}

export function ConfirmModal({title,body,confirmLabel,danger,busy,onConfirm,onCancel,testId}: {
  title:ReactNode;body:ReactNode;confirmLabel:string;danger?:boolean;busy?:boolean;onConfirm:()=>void;onCancel:()=>void;testId?:string;
}) {
  return <Modal title={title} size="s" onClose={()=>{if(!busy) onCancel();}} testId={testId} footer={<>
    <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
    <button type="button" className={`btn ${danger?'danger fillb':'pri'}`} disabled={busy} onClick={onConfirm}>{confirmLabel}</button>
  </>}>{body}</Modal>;
}
