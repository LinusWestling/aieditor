import { hint } from '../../state/desktop.ts';
import { Modal } from './Modal.tsx';

const ROWS: Array<[string, string]> = [
  ['J / K  or  ↓ / ↑', 'Next / previous file'],
  ['S  or  Space', 'Stage or unstage the file, then move to the next'],
  [']  /  [', 'Jump to the next / previous hunk button (Enter stages it)'],
  ['C', 'Write the commit message'],
  [hint('⏎'), 'Commit (in the message box)'],
  ['Esc', 'Leave the message box'],
  ['V', 'Split / unified diff'],
  ['W', 'Wrap long lines'],
  ['E', 'Edit the file / back to the diff'],
  [hint('S'), 'Save (in the editor)'],
  [hint('K'), 'Command palette'],
  ['/', 'Filter the file list'],
  ['→  /  ←', 'In the file tree: open / close a folder, step in / to the parent'],
  ['S  on a folder', 'Stage or unstage everything in the folder'],
  ['?', 'This list'],
];

/** The review tab's keyboard map. */
export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" glyph="cmd" width={480} onClose={onClose} closeButton>
      <div className="stack" style={{ gap: 'var(--s2)' }} data-testid="shortcuts">
        {ROWS.map(([k, d]) => (
          <div key={k} className="row" style={{ gap: 'var(--s3)' }}>
            <span className="kbd" style={{ minWidth: 120, justifyContent: 'center', whiteSpace: 'nowrap' }}>
              {k}
            </span>
            <span className="sm t2">{d}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
