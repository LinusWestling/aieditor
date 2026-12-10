import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Icon } from './Icon.tsx';

type ChoiceProps = { on: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean; testId?: string };

export function Toggle({ on,onChange,label,disabled,size,testId }: ChoiceProps & {size?: 's'}) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label}
    className={`tog${on?' on':''}${size?' s':''}`} onClick={()=>onChange(!on)} disabled={disabled} data-testid={testId}/>;
}
export function Checkbox({on,onChange,label,disabled,testId}: ChoiceProps) {
  // biome-ignore lint/a11y/useSemanticElements: retain the wireframe checkbox and existing Chk button behavior.
  return <button type="button" role="checkbox" aria-checked={on} aria-label={label} className={`chk${on?' on':''}`} onClick={()=>onChange(!on)} disabled={disabled} data-testid={testId}/>;
}

export function Segmented<T extends string>({value,options,onChange,ariaLabel,size}: {
  value:T; options: readonly {value:T; label: ReactNode; icon?:string; title?:string; testid?:string; disabled?:boolean}[];
  onChange:(value:T)=>void; ariaLabel:string; size?:'s';
}) {
  return <fieldset aria-label={ariaLabel} className={`seg${size?' s':''}`}>{options.map(option=><button type="button" key={option.value} className={value===option.value?'on':undefined} aria-pressed={value===option.value} disabled={option.disabled} onClick={()=>onChange(option.value)} title={option.title} data-testid={option.testid}>{option.icon && <Icon name={option.icon} size="s"/>}{option.label}</button>)}</fieldset>;
}

export function IconButton({icon,label,ghost,size,className='', ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {icon:string;label:string;ghost?:boolean;size?:'s'}) {
  return <button type="button" title={label} {...props} aria-label={label} className={`btn icon${ghost?' ghost':''}${size?' sm':''} ${className}`.trim()}><Icon name={icon} size={size}/></button>;
}
