import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/**
 * Terminal drawer (D15, desktop only). W3 owns this folder: xterm.js drawer per repo/worktree
 * (sh-terminal), ⌃` toggle, terminal.* methods. The Shell already mounts both components.
 */
export function TerminalButton() {
  const { api, toast } = useApp();
  if (api.role !== 'desktop') return null;
  return (
    <button
      type="button"
      className="btn icon ghost desk"
      title="Terminal (⌃`)"
      onClick={() => toast('Terminal drawer arrives with workstream W3')}
    >
      <Icon name="term" />
    </button>
  );
}

export function TerminalDrawer() {
  return null;
}
