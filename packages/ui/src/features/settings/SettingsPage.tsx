import { APP_NAME } from '@aieditor/shared';
import { useEffect } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { PanelHeader } from '../../design/layout.tsx';
import { useApp } from '../../state/app.tsx';
import { desktop } from '../../state/desktop.ts';
import { overlays, type SettingsPage as Page, useOverlays } from '../../state/overlays.ts';
import { useUpdate } from '../../state/update.ts';
import { AgentsSettings } from './AgentsSettings.tsx';
import { ApprovalsSettings } from './ApprovalsSettings.tsx';
import { RemoteSettings } from './remoteSlot.tsx';
import { SkillsSettings } from './SkillsSettings.tsx';

/** [page, icon, label, what the page is for]. */
const NAV: Array<[Page, string, string, string]> = [
  [
    'agents',
    'agent',
    'Agents',
    'The coding agents you can start, how they sign in, and how they hand off work.',
  ],
  ['approvals', 'shield', 'Approvals', 'What agents may do without asking you first.'],
  [
    'skills',
    'skill',
    'Skills & instructions',
    'Skills and instruction files your agents read, in one place for all of them.',
  ],
  ['remote', 'phone', 'Remote access & devices', 'Follow and approve sessions from your phone.'],
];

/** The settings pages (st-*): a side list and the page body. Replaces the tab body while open. */
export function SettingsPage() {
  const { settings } = useOverlays();
  const { api } = useApp();
  const update = useUpdate();
  const open = settings !== null;
  // Esc leaves Settings unless something inside it (a field, a menu, a dialog) wants the key first.
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input,textarea,select,[contenteditable="true"],.xterm')) return;
      if (document.querySelector('.veil,.pop,[role=dialog],[role=menu]')) return;
      overlays.closeSettings();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open]);
  if (!settings) return null;
  const page = NAV.find(([id]) => id === settings);
  const body =
    settings === 'agents' ? (
      <AgentsSettings />
    ) : settings === 'approvals' ? (
      <ApprovalsSettings />
    ) : settings === 'skills' ? (
      <SkillsSettings />
    ) : RemoteSettings ? (
      <RemoteSettings />
    ) : (
      <div className="note-k">
        <Icon name="warn" size="s" />
        Remote access is set up by its own module, which is not part of this build yet.
      </div>
    );
  return (
    <>
      <aside className="panel side sets" data-testid="settings-nav">
        <PanelHeader title={<b>Settings</b>} onBack={overlays.closeSettings} />
        <div className="list">
          {NAV.map(([id, icon, label]) => (
            <button
              type="button"
              key={id}
              className={`snav${settings === id ? ' on' : ''}`}
              aria-current={settings === id}
              title={label}
              onClick={() => overlays.openSettings(id)}
            >
              <Icon name={icon} size="s" />
              <span className="nm">{label}</span>
            </button>
          ))}
        </div>
        <span className="sp" />
        <div className="t3 xs sets-ver" style={{ padding: 'var(--s4)' }}>
          {APP_NAME} {desktop?.appVersion ?? api.app?.version}
          {update.state === 'downloaded' && (
            <>
              {' · '}
              <button type="button" className="acc bare" onClick={() => overlays.setUpdate(true)}>
                {update.version} ready
              </button>
            </>
          )}
        </div>
      </aside>
      <section className="panel grow" data-testid="settings-page">
        <div className="fill settings-scroll" data-testid="settings-scroll">
          <div className="settings-body">
            <header className="settings-hd">
              <h2>{page?.[2]}</h2>
              <span className="t3 xs">{page?.[3]}</span>
            </header>
            {body}
          </div>
        </div>
      </section>
    </>
  );
}
