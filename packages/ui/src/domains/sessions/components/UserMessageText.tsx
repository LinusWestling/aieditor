import type { ReactNode } from 'react';
import { skillTokens, splitTokens } from '../slash.ts';

/** Draw skill references (`/name`, `Use the name skill:`) as chips. */
function withSkillChips(text: string, knownSkills?: ReadonlySet<string>): ReactNode {
  const tokens = skillTokens(text, knownSkills);
  if (!tokens.length) return text;
  return splitTokens(text, tokens).map((part, i) =>
    part.token ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts come from the fixed message text
      <span key={i} className="ag-skill-tok" data-testid="msg-skill">
        {part.text}
      </span>
    ) : (
      part.text
    ),
  );
}

/** Keep pasted conversations readable in the timeline without changing their text. */
export function UserMessageText({
  text,
  knownSkills,
}: {
  text: string;
  knownSkills?: ReadonlySet<string> | undefined;
}) {
  const lines = text.split('\n');
  if (lines.length < 12) return <>{withSkillChips(text, knownSkills)}</>;

  return (
    <details>
      <summary>Show message ({lines.length} lines)</summary>
      {withSkillChips(text, knownSkills)}
    </details>
  );
}
