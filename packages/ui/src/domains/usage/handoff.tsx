import { APP_NAME, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useState } from 'react';
import { useAction } from '../../api/action.ts';
import { Avatar } from '../../design/Icon.tsx';
import { ConfirmModal } from '../../design/Modal.tsx';
import { useApp } from '../../state/app.tsx';

export interface HandoffTarget {
  sessionId: string;
  provider: ProviderId;
}

/**
 * Hand off to another provider when a limit is hit (D35). Never automatic: this only runs from a click.
 * The Agent tab's dialog (ag-handoff) listens for `app:handoff` and calls preventDefault; without it,
 * `pending` is set and `<HandoffConfirm>` asks here.
 */
export function useHandoff() {
  const { api, toast } = useApp();
  const [pending, setPending] = useState<HandoffTarget | null>(null);
  const request = (sessionId: string, provider: ProviderId) => {
    const ev = new CustomEvent('app:handoff', { detail: { sessionId, provider }, cancelable: true });
    if (window.dispatchEvent(ev)) setPending({ sessionId, provider });
  };
  const [start, busy] = useAction(async (t: HandoffTarget) => {
    const r = await api.call('hub.handoff', t);
    toast(`Started ${PROVIDERS[t.provider].label}: it reads this chat`);
    return r;
  });
  const confirm = async () => {
    if (!pending) return;
    await start(pending);
    setPending(null);
  };
  return { pending, busy, request, confirm, cancel: () => setPending(null) };
}

/** The fallback confirm for `useHandoff`: renders nothing until a handoff is pending. */
export function HandoffConfirm({ handoff }: { handoff: ReturnType<typeof useHandoff> }) {
  const { pending, busy, confirm, cancel } = handoff;
  if (!pending) return null;
  const label = PROVIDERS[pending.provider].label;
  return (
    <ConfirmModal
      title={
        <span className="row">
          <Avatar provider={pending.provider} size="l" />
          Continue with {label}?
        </span>
      }
      body={
        <>
          A new session starts with this chat as context. Nothing starts until you press Start: {APP_NAME}{' '}
          never hands off on its own, and the paused session stays where it is.
        </>
      }
      confirmLabel={`Start ${label}`}
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={cancel}
      testId="handoff-confirm"
    />
  );
}
