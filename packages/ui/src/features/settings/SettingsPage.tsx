import { APP_NAME } from '@aieditor/shared';
import { useEffect } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { overlays, type SettingsPage as Page, useOverlays } from '../../shell/overlays.ts';
import { useUpdate } from '../../shell/useUpdate.ts';
import { useApp } from '../../state/app.tsx';
import { desktop } from '../../state/desktop.ts';
import { AgentsSettings } from './AgentsSettings.tsx';
import { ApprovalsSettings } from './ApprovalsSettings.tsx';
import { RemoteSettings } from './remoteSlot.tsx';
import { SkillsSettings } from './SkillsSettings.tsx';

const NAV: Array<[Page, string, string, string]> = [
  ['agents', 'agent', 'Agents', 'Agents'],
  ['approvals', 'shield', 'Approvals', 'Approvals'],
  ['skills', 'skill', 'Skills & instructions', 'Skills & instructions'],
  ['remote', 'phone', 'Remote access & devices', 'Remote access & devices'],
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
        <div className="ph">
          <button type="button" className="btn icon sm ghost" title="Back" onClick={overlays.closeSettings}>
            <Icon name="cl" size="s" />
          </button>
          <b>Settings</b>
        </div>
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
              <button
                type="button"
                className="acc"
                style={{ all: 'unset', cursor: 'pointer' }}
                onClick={() => overlays.setUpdate(true)}
              >
                {update.version} ready
              </button>
            </>
          )}
        </div>
      </aside>
      <section className="panel grow" data-testid="settings-page">
        <div className="fill">
          <div className="settings-body">
            <div className="sh3" style={{ marginTop: 0 }}>
              {NAV.find(([id]) => id === settings)?.[3]}
            </div>
            {body}
          </div>
        </div>
      </section>
    </>
  );
}
