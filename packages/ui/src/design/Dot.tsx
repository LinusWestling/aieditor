export type DotTone = 'run' | 'wait' | 'done' | 'idle' | 'err' | 'warn' | 'ok' | 'cold';

/** Small status dot (`.dot`): run pulses, wait is a ring, idle is dashed. Decorative: say the state in text too. */
export function Dot({ tone, className }: { tone: DotTone; className?: string }) {
  return <span aria-hidden="true" className={`dot ${tone}${className ? ` ${className}` : ''}`} />;
}
