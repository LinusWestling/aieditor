import type { ApprovalMode, SessionSummary } from '@aieditor/shared';
import { useState } from 'react';
import { useApp } from '../../state/app.tsx';
import { relaunchConfirm, relaunchNotice } from './relaunchNotice.ts';

/** A model / effort / mode switch waiting for sub-agents: one quiet line, and "Apply now" (confirmed inline). */
export function RelaunchNotice({ s }: { s: SessionSummary }) {
  const { api, toast } = useApp();
  const [ask, setAsk] = useState(false);
  const p = s.pendingRelaunch;
  if (!p) return null;
  const apply = () => {
    setAsk(false);
    const sessionId = s.id;
    const done =
      p.reason === 'effort'
        ? api.call('session.setEffort', { sessionId, effort: p.value, force: true })
        : p.reason === 'model'
          ? api.call('session.setModel', { sessionId, model: p.value, force: true })
          : api.call('session.setMode', {
              sessionId,
              mode: p.value as ApprovalMode,
              force: true,
              ...(p.value === 'yolo' ? { confirmYolo: true } : {}),
            });
    done.catch((e: Error) => toast(e.message, 'error'));
  };
  return (
    <div className="t3 sm" style={{ padding: '4px 16px 0' }} data-testid="relaunch-notice">
      {ask ? (
        <>
          {relaunchConfirm(p)}{' '}
          <button type="button" className="ag-link acc" onClick={apply} data-testid="relaunch-confirm">
            Apply now
          </button>
          {' · '}
          <button type="button" className="ag-link" onClick={() => setAsk(false)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          {relaunchNotice(p)}
          {' · '}
          <button
            type="button"
            className="ag-link acc"
            onClick={() => setAsk(true)}
            data-testid="relaunch-apply"
          >
            Apply now
          </button>
        </>
      )}
    </div>
  );
}
