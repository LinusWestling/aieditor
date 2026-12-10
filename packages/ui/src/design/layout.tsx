import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './controls.tsx';

export function PanelHeader({title, back='Back', onBack, actions}: {title:ReactNode; back?:string; onBack?:()=>void; actions?: ReactNode}) {
  return <div className="ph">{onBack && <IconButton icon="cl" label={back} size="s" ghost onClick={onBack}/>}<span className="ttl grow">{title}</span>{actions}</div>;
}

export function Empty({children, tone='t3', icon, title, action}: {children?:ReactNode;tone?:'t2'|'t3';icon?:string;title?:ReactNode;action?:ReactNode}) {
  return <div className={`empty sm ${tone}`}>{icon && <Glyph icon={icon}/>} {title && <b>{title}</b>}{children}{action}</div>;
}

export function Glyph({icon,tone,size}: {icon:string;tone?:'bad'|'warn';size?:'l'}) {
  return <div className={['glyph',tone,size].filter(Boolean).join(' ')}><Icon name={icon}/></div>;
}
/** One collapsible group: label, a short count, and the content only when open. */
export function Disclosure({
  label,
  meta,
  warn,
  open,
  onToggle,
  children,
  testId,
}: {
  label: ReactNode;
  meta?: ReactNode;
  warn?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className={`kn-g${open ? ' open' : ''}`}>
      <button type="button" className="it kn-gh" aria-expanded={open} onClick={onToggle} data-testid={testId}>
        <span className="sm grow">{label}</span>
        <span className={`xs ${warn ? 'warn-t' : 't3'}`}>{meta}</span>
        <Icon name={open ? 'cd' : 'cr'} size="s" />
      </button>
      {open && <div className="kn-gb">{children}</div>}
    </div>
  );
}

