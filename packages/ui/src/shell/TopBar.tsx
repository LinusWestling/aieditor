import type { GitStatus } from '@aieditor/shared';
import { Icon } from '../design/Icon.tsx';
import { PaletteButton } from '../features/palette/Palette.tsx';
import { RemotePill } from '../features/remote/RemotePill.tsx';
import { TerminalButton } from '../features/terminal/Terminal.tsx';
import { type TabId, useApp } from '../state/app.tsx';
import { BranchPill } from '../tabs/review/BranchPill.tsx';
import { ProfileMenu } from './ProfileMenu.tsx';
import { RepoSwitcher } from './RepoSwitcher.tsx';
import { usePopover } from './usePopover.ts';

/** The shell's top bar (sh-* screens): repo + branch, the 3 tabs, palette, terminal, remote, profile. */
export function TopBar({ status }: { status: GitStatus | undefined }) {
  const { repo, tab, setTab } = useApp();
  const switcher = usePopover();
  const profile = usePopover();
  const head = status?.branch ?? repo?.head;
  const changed = status ? status.entries.length : 0;
  const tabs: Array<[TabId, string, string, number]> = [
    ['agent', 'Agent', 'agent', 0],
    ['review', 'Code review', 'commit', changed],
    ['preview', 'Preview', 'eye', 0],
  ];
  return (
    <div className="top">
      <div className="l">
        <div ref={switcher.ref} style={{ position: 'relative' }}>
          <button type="button" className="pill" onClick={switcher.toggle} data-testid="repo-pill">
            <b>{repo?.name ?? 'Open a repository'}</b>
            <Icon name="cd" size="s" />
          </button>
          {switcher.open && <RepoSwitcher onClose={() => switcher.setOpen(false)} />}
        </div>
        {repo && <BranchPill head={head} />}
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([id, label, icon, badge]) => (
          <button
            type="button"
            role="tab"
            key={id}
            aria-selected={tab === id}
            className={tab === id ? 'on' : ''}
            onClick={() => setTab(id)}
          >
            <Icon name={icon} size="s" />
            {label}
            {badge > 0 && <span className="badge">{badge}</span>}
          </button>
        ))}
      </div>
      <div className="r">
        <PaletteButton />
        <TerminalButton />
        <RemotePill />
        <div ref={profile.ref} style={{ position: 'relative' }}>
          <button
            type="button"
            className="me-btn"
            style={{ ['--v' as string]: '0%' }}
            title="Profile and settings"
            onClick={profile.toggle}
            data-testid="profile-btn"
          >
            <span className="ring" />
            <span className="face">
              <Icon name="user" />
            </span>
          </button>
          {profile.open && <ProfileMenu />}
        </div>
      </div>
    </div>
  );
}
