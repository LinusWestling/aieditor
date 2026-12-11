import type { RecentRepo } from '@aieditor/shared';
import { useState } from 'react';
import { IconButton } from '../../design/controls.tsx';
import { Icon } from '../../design/Icon.tsx';
import { Menu } from '../../design/Popover.tsx';
import { useOpenRepository } from '../../domains/git/open.ts';
import { useApp } from '../../state/app.tsx';
import { draftRepoItems } from './draftRepo.ts';

/**
 * The new session's repository, in its composer: the Agent tab spans every repository, so a new chat says
 * (and lets the user change) where it will work. The checkout toggle sits next to it.
 */
export function DraftRepoPicker({
  repoId,
  onPick,
}: {
  repoId: string | undefined;
  onPick: (repoId: string) => void;
}) {
  const { repos, labelOf } = useApp();
  const { openFolder, busy, available } = useOpenRepository((repo) => onPick(repo.id));
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const cur = repos.find((r) => r.id === repoId);
  const icon = (r: RecentRepo | undefined) => (r?.kind === 'folder' ? 'folder' : 'branch');
  return (
    <>
      <button
        type="button"
        className={`mode ag-wt${cur ? '' : ' need'}`}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        title={cur ? `New session in ${cur.path}` : 'Choose the project this session works in'}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
        data-testid="draft-repo"
      >
        <Icon name={icon(cur)} size="s" />
        <span className="ell ag-draft-repo">{cur ? labelOf(cur) : 'Choose a project'}</span>
        <Icon name="cd" size="s" />
      </button>
      {available && (
        <IconButton
          icon="plus"
          label="Add project folder…"
          size="s"
          ghost
          disabled={busy}
          onClick={() => void openFolder()}
          data-testid="draft-repo-add"
        />
      )}
      {anchor && (
        <Menu
          anchor={anchor}
          width={260}
          testId="draft-repo-menu"
          onClose={() => setAnchor(null)}
          items={draftRepoItems(repos).map((r) => ({
            label: labelOf(r),
            hint: r.path,
            icon: r.id === repoId ? 'check' : icon(r),
            run: () => onPick(r.id),
            testid: `draft-repo-${r.id}`,
          }))}
        />
      )}
    </>
  );
}
