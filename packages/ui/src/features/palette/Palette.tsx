import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/** Command palette (sh-palette, ⌘K). W7 owns this folder. */
export function PaletteButton() {
  const { toast } = useApp();
  return (
    <button
      type="button"
      className="pill ghost desk"
      title="Command palette"
      onClick={() => toast('Command palette (sh-palette) is not built yet')}
    >
      <Icon name="search" size="s" />
      <span className="kbd">⌘K</span>
    </button>
  );
}
