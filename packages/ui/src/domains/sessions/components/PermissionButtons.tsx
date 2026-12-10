import type { PermissionRequest } from '@aieditor/shared';
import { useState } from 'react';
import { useApp } from '../../../state/app.tsx';
import { permissionActions } from '../logic.ts';

/**
 * Answer a permission request (permission.respond). `busy` stays set after a successful answer: the request
 * leaves the list and its card unmounts, so a second click can't send another answer meanwhile.
 */
export function usePermissionAnswer(req: PermissionRequest): {
  answer: (optionId: string | undefined, note?: boolean) => Promise<void>;
  busy: boolean;
} {
  const { api, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const answer = async (optionId: string | undefined, note = false) => {
    if (!optionId || busy) return;
    setBusy(true);
    try {
      await api.call('permission.respond', { requestId: req.id, optionId, ...(note ? { note } : {}) });
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return { answer, busy };
}

/**
 * The answer buttons of a permission request, from `permissionActions` (one wording on desktop and phone,
 * including plan approval). `inline`: the desktop card's row, allow choices left and deny right, with key
 * hints (`hints={false}` where the keys are not bound). `stack`: full-width phone buttons in the same order.
 */
export function PermissionButtons({
  req,
  answer,
  busy,
  layout,
  hints = true,
  onDenyWithNote,
}: {
  req: PermissionRequest;
  answer: (optionId: string | undefined, note?: boolean) => Promise<void>;
  busy: boolean;
  layout: 'inline' | 'stack';
  /** Show the ⌘⏎ / ⌘⌫ key hints (inline layout). */
  hints?: boolean;
  /** Deny, then let the user tell the agent why (inline layout only). */
  onDenyWithNote?: (() => void) | undefined;
}) {
  const { actions } = permissionActions(req);
  if (layout === 'stack')
    return (
      <>
        {actions.map((a) => (
          <button
            type="button"
            key={a.optionId}
            disabled={busy}
            className={`btn lg block${a.side === 'deny' ? ' ghost' : a.primary ? ' pri' : ''}`}
            onClick={() => answer(a.optionId)}
          >
            {a.label}
          </button>
        ))}
      </>
    );
  const button = (a: (typeof actions)[number]) => (
    <button
      key={a.optionId}
      type="button"
      className={`btn${a.primary ? ' pri' : a.quiet ? ' ghost' : ''}`}
      disabled={busy}
      onClick={() => answer(a.optionId)}
    >
      {a.label}
      {hints && a.key && (
        <>
          {' '}
          <span className="k">{a.key}</span>
        </>
      )}
    </button>
  );
  const deny = actions.filter((a) => a.side === 'deny');
  const withNote = onDenyWithNote ? deny.find((a) => a.denyOnce) : undefined;
  return (
    <div className="acts">
      {actions.filter((a) => a.side === 'allow').map(button)}
      <span className="sp" />
      {withNote && onDenyWithNote && (
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() => answer(withNote.optionId, true).then(onDenyWithNote)}
        >
          Deny with note…
        </button>
      )}
      {deny.map(button)}
    </div>
  );
}
