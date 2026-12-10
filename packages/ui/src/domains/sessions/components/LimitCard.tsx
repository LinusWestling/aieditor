import { PROVIDERS, type ProviderId, type ProviderUsage, type SessionSummary } from '@aieditor/shared';
import { useNow } from '../../../design/hooks/useNow.ts';
import { Avatar } from '../../../design/Icon.tsx';
import { limitCountdown } from '../logic.ts';

/**
 * A session's provider hit its usage limit: the countdown to its reset and, only if the user chooses, a
 * hand-off to another provider (which reads the chat through the hub). Nothing happens on its own.
 */
export function LimitCard({
  s,
  usage,
  onHandoff,
  testId = 'ph-limit',
}: {
  s: SessionSummary;
  usage: ProviderUsage;
  onHandoff: (p: ProviderId) => void;
  testId?: string;
}) {
  const now = useNow(1000);
  const hms = limitCountdown(usage.limitHit?.resetsAt, now);
  const others = (Object.keys(PROVIDERS) as ProviderId[]).filter((p) => p !== s.provider);
  return (
    <div className="tc bad" data-testid={testId}>
      <div className="h">
        <span className="dot err" />
        <span className="ttl plain" style={{ fontWeight: 600 }}>
          {PROVIDERS[s.provider].label} {hms !== null ? `resets in ${hms}` : 'hit its limit'}
        </span>
      </div>
      <div className="bd stack gap-2">
        <div className="t2 xs">
          Only if you choose: continue with another provider, which reads this chat via the hub. Nothing
          happens on its own.
        </div>
        {others.slice(0, 2).map((p, i) => (
          <button
            type="button"
            key={p}
            className={`btn lg block${i === 0 ? ' pri' : ''}`}
            onClick={() => onHandoff(p)}
          >
            <Avatar provider={p} size="s" />
            Hand off to {PROVIDERS[p].label}
          </button>
        ))}
      </div>
    </div>
  );
}
