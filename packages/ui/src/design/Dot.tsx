export function Dot({tone}: {tone: 'run'|'wait'|'done'|'idle'|'err'|'warn'|'ok'|'cold'}) {
  return <span aria-hidden="true" className={`dot ${tone}`}/>;
}
