import { useState } from 'react';
import { Modal } from '../../design/Modal.tsx';

/** One-field dialog (branch name). */
export function PromptModal({
  title,
  label,
  placeholder,
  confirm,
  initial = '',
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  placeholder?: string;
  confirm: string;
  initial?: string;
  onSubmit: (v: string) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState(initial);
  const ok = v.trim().length > 0 && !/[\s~^:?*[\\]/.test(v.trim()) && !v.startsWith('-');
  return (
    <Modal
      title={title}
      onClose={onClose}
      size="s"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn pri${ok ? '' : ' dis'}`}
            disabled={!ok}
            onClick={() => onSubmit(v.trim())}
            data-testid="prompt-ok"
          >
            {confirm}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="prompt-input">{label}</label>
        <div className="in focus">
          <input
            id="prompt-input"
            // biome-ignore lint/a11y/noAutofocus: dialog opened by an explicit click
            autoFocus
            className="mono"
            value={v}
            placeholder={placeholder}
            onChange={(e) => setV(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ok && onSubmit(v.trim())}
          />
        </div>
      </div>
    </Modal>
  );
}
