import type { BranchHead } from '@aieditor/shared';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

/**
 * Branch pill in the top bar. W1 owns it: replace the toast with the cr-branch picker
 * (checkout, create, fetch) as a popover anchored here.
 */
export function BranchPill({ head }: { head: BranchHead | undefined }) {
  const { toast } = useApp();
  return (
    <button
      type="button"
      className="pill ghost mono desk"
      onClick={() => toast('Branch picker arrives with workstream W1 (cr-branch)')}
      data-testid="branch-pill"
    >
      <Icon name="branch" size="s" />
      <span className="ell" style={{ maxWidth: 200 }}>
        {head?.branch ?? `detached ${head?.oid?.slice(0, 7) ?? ''}`}
      </span>
      {head && (head.ahead > 0 || head.behind > 0) && (
        <span className="t3">
          ↑{head.ahead} ↓{head.behind}
        </span>
      )}
    </button>
  );
}
