import type { ProviderId } from '@aieditor/shared';
import { providerVar } from './Icon.tsx';

/**
 * One usage-limit line: label, a bar in the provider's hue (warn from 90 %), the percentage and the
 * reset time. `pct: null` shows "n/a · not reported". `resetLabel` is already formatted ("in 2 h").
 */
export function Meter({
  label,
  pct,
  resetLabel,
  title,
  provider,
}: {
  label: string;
  pct: number | null;
  resetLabel?: string;
  title?: string | undefined;
  provider: ProviderId;
}) {
  if (pct === null)
    return (
      <div className="mline" title={title}>
        <span>{label}</span>
        <span className="meter na" />
        <b className="t3">n/a</b>
        <span className="rs">not reported</span>
      </div>
    );
  return (
    <div className="mline" title={title}>
      <span>{label}</span>
      <span
        className={`meter ${pct >= 90 ? 'warn' : 'p'}`}
        style={{ ['--v' as string]: `${pct}%`, ['--pc' as string]: providerVar(provider) }}
      />
      <b>{Math.max(0, Math.round(pct))}%</b>
      <span className="rs">{resetLabel ? `↻ ${resetLabel}` : ''}</span>
    </div>
  );
}
