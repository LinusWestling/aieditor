import { APP_NAME, PROVIDERS, type ProviderId, type ThemePref } from '@aieditor/shared';
import { useRpc } from '../api/hooks.ts';
import { Avatar, Icon } from '../design/Icon.tsx';
import { useApp } from '../state/app.tsx';
import { desktop } from '../state/desktop.ts';

/**
 * sh-profile (D31): providers with plan/login/usage, paired devices, theme, settings, quit.
 * Providers/usage come from usage.snapshot (W7); devices from devices.list (W5). Until those
 * land, rows show "n/a": nothing is estimated (D35).
 */
export function ProfileMenu() {
  const { api, theme, setTheme, toast } = useApp();
  const usage = useRpc('usage.snapshot', {});
  const devices = useRpc('devices.list', api.role === 'desktop' ? {} : null);
  const themes: Array<[ThemePref, string, string]> = [
    ['system', 'monitor', 'System'],
    ['dark', 'moon', 'Dark'],
    ['light', 'sun', 'Light'],
  ];
  return (
    <div
      className="pop"
      style={{ right: 0, top: 40, width: 392, padding: 'var(--s2)' }}
      data-testid="profile-menu"
    >
      <div className="row" style={{ padding: 'var(--s2) var(--s2) var(--s3)' }}>
        <span className="me-btn" style={{ width: 36, height: 36 }}>
          <span className="ring" />
          <span className="face">
            <Icon name="user" />
          </span>
        </span>
        <div className="grow">
          <b>This computer</b>
          <div className="t3 xs">
            {api.app?.hostname} · {APP_NAME} {api.app?.version} · no {APP_NAME} account
          </div>
        </div>
      </div>
      <div className="row" style={{ padding: '0 var(--s2)' }}>
        <span className="cap">Providers</span>
      </div>
      {(Object.keys(PROVIDERS) as ProviderId[]).map((p) => {
        const u = usage.data?.find((x) => x.provider === p);
        return (
          <div key={p} className="provrow">
            <Avatar provider={p} size="l" />
            <div className="stack" style={{ gap: 4 }}>
              <div className="row">
                <b className="sm">{PROVIDERS[p].label}</b>
                <span className="t3 xs ell">{u?.login.plan ?? ''}</span>
              </div>
              <div className="mline">
                <span>limits</span>
                <span className="meter na" />
                <b className="t3">n/a</b>
                <span className="rs">{u ? '' : 'not reported'}</span>
              </div>
            </div>
          </div>
        );
      })}
      <hr className="d" />
      <div className="row" style={{ padding: 'var(--s1) var(--s2)' }}>
        <span className="cap">Paired devices</span>
      </div>
      {(devices.data ?? []).map((d) => (
        <div key={d.id} className="it">
          <Icon name="phone" size="s" />
          <span className="sm">{d.name}</span>
        </div>
      ))}
      {!devices.data?.length && <div className="it t3 sm">No paired devices</div>}
      <hr className="d" />
      <div className="row" style={{ padding: 'var(--s1) var(--s2)' }}>
        <span className="sm">Theme</span>
        <span className="sp" />
        <span className="seg">
          {themes.map(([k, icon, label]) => (
            <button
              type="button"
              key={k}
              aria-pressed={theme === k}
              className={theme === k ? 'on' : ''}
              onClick={() => setTheme(k)}
            >
              <Icon name={icon} size="s" />
              {label}
            </button>
          ))}
        </span>
      </div>
      <hr className="d" />
      <button type="button" className="it" onClick={() => toast('Settings arrive with workstream W7')}>
        <Icon name="gear" size="s" />
        <span className="sm">Settings</span>
      </button>
      {desktop && (
        <button type="button" className="it" onClick={() => desktop?.quit()}>
          <Icon name="power" size="s" />
          <span className="sm">Quit {APP_NAME}</span>
        </button>
      )}
    </div>
  );
}
