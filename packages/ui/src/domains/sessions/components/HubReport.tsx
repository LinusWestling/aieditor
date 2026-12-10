import type { ProviderId } from '@aieditor/shared';
import type { ReactNode } from 'react';
import { Avatar, providerVar } from '../../../design/Icon.tsx';

/**
 * The frame of a hub report card (`.tc.rep` in the sending provider's hue): done dot, avatar, a sans title,
 * a right-hand meta or chip, then the body (the quoted report and its actions).
 */
export function HubReport({
  provider,
  title,
  side,
  avatarSize,
  dot = 'done',
  testId = 'hub-item',
  direction = 'report',
  children,
}: {
  provider: ProviderId | undefined;
  title: ReactNode;
  side?: ReactNode;
  avatarSize?: 's';
  dot?: string;
  testId?: string;
  direction?: string;
  children: ReactNode;
}) {
  const pc = provider ? { ['--pc' as string]: providerVar(provider) } : undefined;
  return (
    <div className="tc rep" style={pc} data-testid={testId} data-direction={direction}>
      <div className="h">
        <span className={`dot ${dot}`} />
        {provider && <Avatar provider={provider} {...(avatarSize ? { size: avatarSize } : {})} />}
        <span className="ttl plain" style={{ fontWeight: 600 }}>
          {title}
        </span>
        <span className="sp" />
        {side}
      </div>
      <div className="bd stack gap-3">{children}</div>
    </div>
  );
}
