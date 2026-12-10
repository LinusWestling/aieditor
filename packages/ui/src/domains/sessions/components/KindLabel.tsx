import { Icon } from '../../../design/Icon.tsx';
import { kindInfo } from '../logic.ts';

/** A tool call's kind ("shell", "edit" …) with its icon, as the head of a tool card. */
export function KindLabel({ kind }: { kind: string }) {
  const k = kindInfo(kind);
  return (
    <span className="kind">
      <Icon name={k.icon} />
      {k.label}
    </span>
  );
}
