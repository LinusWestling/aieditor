import type { FileChange, SessionSummary, ToolCall } from '@aieditor/shared';
import { useState } from 'react';
import { Modal } from '../../design/Modal.tsx';
import { useApp } from '../../state/app.tsx';
import { DiffLines, patchRows } from './ToolCard.tsx';

/** Revert an agent edit (ag-revert). Warns on conflict; the agent is told with its next prompt. */
export function RevertModal({
  s,
  call,
  change,
  label,
  onDone,
}: {
  s: SessionSummary;
  call: ToolCall;
  change: FileChange;
  label: string;
  onDone: () => void;
}) {
  const { api } = useApp();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Reverting swaps the sides: what was added goes away, what was removed comes back.
  const rows = patchRows(change.patch ?? '', 20).map((r) => ({
    ...r,
    t: r.t === '+' ? ('-' as const) : r.t === '-' ? ('+' as const) : r.t,
  }));
  const firstLine = rows.find((r) => r.t !== ' ')?.n;
  const changed = rows.filter((r) => r.t !== ' ');
  const verb = changed.every((r) => r.t === '-')
    ? 'Removes'
    : changed.every((r) => r.t === '+')
      ? 'Restores'
      : 'Undoes the change at';
  const others = (call.changes ?? []).filter((c) => c.revertible).length - 1;
  // The conflict message stays in the dialog (no toast), so the user reads it next to the diff.
  const revert = async () => {
    setBusy(true);
    try {
      await api.call('session.revertEdit', { sessionId: s.id, toolCallId: call.id });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Revert this edit?"
      glyph="undo"
      glyphTone="accent"
      size="l"
      onClose={onDone}
      testId="revert-modal"
      footer={
        <>
          <button type="button" className="btn" onClick={onDone}>
            Cancel
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={busy}
            data-testid="revert-confirm"
            onClick={revert}
          >
            Revert edit
          </button>
        </>
      }
    >
      <div className="card ag-revert-diff">
        <DiffLines rows={changed} />
      </div>
      <div className="t2 sm">
        {verb}{' '}
        {firstLine
          ? `line${changed.length > 1 ? 's' : ''} ${firstLine}${changed.length > 1 ? '…' : ''} of `
          : ''}
        <span className="mono">{change.path}</span>
        {others > 0 ? ` and ${others} more file${others === 1 ? '' : 's'} from this step` : ''}. Later edits
        to this file are kept. {label} is told its edit was reverted.
      </div>
      {err && <div className="note-k">{err}</div>}
    </Modal>
  );
}
