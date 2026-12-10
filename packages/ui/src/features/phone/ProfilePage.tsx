import { APP_NAME, type ThemePref } from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { useRpc } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { ProviderRows } from './AgentViews.tsx';
import { useSettings, useUsage } from './data.ts';
import type { PhoneNav } from './PhoneMain.tsx';
import { disablePush, enablePush, pushSupported } from './push.ts';

/** ph-profile: providers (read-only), this device, theme, notifications, unpair. */
export function ProfilePage({ nav, onUnpaired }: { nav: PhoneNav; onUnpaired: () => void }) {
  const { api, theme, setTheme, toast } = useApp();
  const usage = useUsage();
  const settings = useSettings();
  const kimiOn = settings?.hub.kimiAgentApproval === true;
  const toggleKimi = () =>
    api
      .call('hub.kimiAgentApproval.set', { enabled: !kimiOn })
      .catch((e: Error) => toast(e.message, 'error'));
  const remote = useRpc('remote.status', {});
  const pushRpc = useRpc('push.status', {});
  const [push, setPush] = useState(false);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (pushRpc.data) setPush(pushRpc.data.subscribed);
  }, [pushRpc.data]);
  const provider =
    remote.data?.provider === 'cloudflare'
      ? 'Cloudflare'
      : remote.data?.provider === 'tailscale'
        ? 'Tailscale'
        : 'Local network';
  const themes: Array<[ThemePref, string]> = [
    ['system', 'System'],
    ['dark', 'Dark'],
    ['light', 'Light'],
  ];
  const togglePush = async () => {
    try {
      if (push) {
        await disablePush(api);
        setPush(false);
      } else {
        const r = await enablePush(api);
        setPush(r === 'on');
        if (r === 'denied') toast('Notifications are blocked in this phone’s settings.', 'error');
        if (r === 'unsupported') toast('Notifications need the installed app (Add to Home Screen).', 'error');
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const unpair = async () => {
    try {
      await disablePush(api).catch(() => {});
      await api.call('devices.unpairSelf', {});
    } catch {
      /* the socket closes as part of unpairing */
    }
    api.forgetDevice();
    localStorage.removeItem('pairedHostname');
    onUnpaired();
  };
  return (
    <>
      <div className="phd">
        <button
          type="button"
          className="btn icon ghost"
          style={{ marginLeft: -8 }}
          onClick={nav.back}
          aria-label="Back"
        >
          <Icon name="cl" size="l" />
        </button>
        <div className="ttl grow">Account</div>
      </div>
      <div className="pbody">
        <div className="pscroll pad" style={{ gap: 'var(--s2)' }} data-testid="ph-profile">
          <div className="row" style={{ paddingBottom: 'var(--s2)' }}>
            <span className="me-btn" style={{ width: 40, height: 40 }}>
              <span className="ring" />
              <span className="face">
                <Icon name="user" />
              </span>
            </span>
            <div>
              <b>Paired with {api.app?.hostname ?? 'your computer'}</b>
              <div className="t3 xs">
                {provider} · connected · {APP_NAME} {api.app?.version}
              </div>
            </div>
          </div>
          <div className="cap">Providers</div>
          <ProviderRows usage={usage} />
          <div className="row" style={{ marginTop: 'var(--s2)' }} data-testid="ph-kimi-agent-approval">
            <span className="stack grow" style={{ gap: 2 }}>
              <span className="sm">Let agents approve Kimi</span>
              <span className="t3 xs">
                Orchestrating sessions may start Kimi and answer its requests without you. Kimi&apos;s terms
                allow interactive personal use only: this can get the account suspended.
              </span>
            </span>
            <button
              type="button"
              className={`tog${kimiOn ? ' on' : ''}`}
              style={{ border: 0, flexShrink: 0 }}
              aria-pressed={kimiOn}
              aria-label="Let agents approve Kimi"
              disabled={!settings}
              onClick={() => void toggleKimi()}
            />
          </div>
          <div className="row" style={{ marginTop: 'var(--s2)' }}>
            <span className="sm">Theme</span>
            <span className="sp" />
            <span className="seg">
              {themes.map(([k, l]) => (
                <button
                  type="button"
                  key={k}
                  className={theme === k ? 'on' : ''}
                  aria-pressed={theme === k}
                  onClick={() => setTheme(k)}
                >
                  {l}
                </button>
              ))}
            </span>
          </div>
          <div className="row">
            <span className="sm">Notifications</span>
            <span className="sp" />
            <button
              type="button"
              className={`tog${push ? ' on' : ''}`}
              style={{ border: 0 }}
              aria-pressed={push}
              aria-label="Notifications"
              disabled={!pushSupported() && !push}
              onClick={togglePush}
            />
          </div>
          {!pushSupported() && <div className="t3 xs">Notifications need the installed app.</div>}
          <span className="sp" style={{ minHeight: 'var(--s6)' }} />
          {confirm ? (
            <div className="card pad stack" style={{ gap: 'var(--s2)' }}>
              <div className="sm">
                Unpair this phone? You’ll need a new code from the computer to pair again.
              </div>
              <div className="row">
                <button type="button" className="btn grow" onClick={() => setConfirm(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn danger fillb grow"
                  onClick={unpair}
                  data-testid="ph-unpair-confirm"
                >
                  Unpair
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn lg block danger"
              style={{ marginBottom: 'var(--s3)' }}
              onClick={() => setConfirm(true)}
            >
              Unpair this phone
            </button>
          )}
        </div>
      </div>
    </>
  );
}
