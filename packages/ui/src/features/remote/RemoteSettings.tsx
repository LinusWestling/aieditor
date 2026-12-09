import { APP_NAME, type PairedDevice } from '@aieditor/shared';
import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { ago, useDevices, useRemoteStatus } from './useRemote.ts';
import './remote.css';

/**
 * st-remote + st-revoke: provider, reachability, the device list with revoke. Exported for W7's
 * Settings page ("Remote access & devices").
 */
export function RemoteSettings({ onPair, onSetup }: { onPair: () => void; onSetup: () => void }) {
  const { api, toast } = useApp();
  const s = useRemoteStatus();
  const devices = useDevices();
  const [revoke, setRevoke] = useState<PairedDevice | null>(null);
  const on = s.state === 'on' || s.state === 'starting';

  const toggle = async () => {
    try {
      if (on) await api.call('remote.disable', {});
      else if (s.provider) await api.call('remote.enable', { provider: s.provider });
      else onSetup();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const doRevoke = async () => {
    if (!revoke) return;
    try {
      await api.call('devices.revoke', { deviceId: revoke.id });
      toast(`${revoke.name} revoked`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setRevoke(null);
  };
  const chip =
    s.state === 'on' ? (
      <span className="chip ac">
        <span className="dot ok" />
        reachable
      </span>
    ) : s.state === 'starting' ? (
      <span className="chip">
        <span className="dot run" />
        starting
      </span>
    ) : s.state === 'error' ? (
      <span className="chip bad">
        <span className="dot err" />
        error
      </span>
    ) : (
      <span className="chip">off</span>
    );

  return (
    <div className="stack" style={{ gap: 'var(--s2)' }} data-testid="remote-settings">
      <div className="sh3" style={{ marginTop: 0 }}>
        <b>Remote access</b>
        <span className="sp" />
        <button
          type="button"
          className="row sm t2 btn ghost sm"
          onClick={toggle}
          aria-pressed={on}
          data-testid="remote-toggle"
        >
          <span className={`tog${on ? ' on' : ''}`} />
          {on ? `On while ${APP_NAME} is open` : 'Off'}
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
      <div
        className={`opt${s.provider === 'tailscale' ? ' on' : ''}`}
        style={{ alignItems: 'center' }}
        onClick={onSetup}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSetup()}
      >
        <span className={`radio${s.provider === 'tailscale' ? ' on' : ''}`} />
        <div className="grow" style={{ minWidth: 0 }}>
          <b>Tailscale</b>
          <div className={`xs ell ${s.provider === 'tailscale' && s.appUrl ? 'mono t2' : 't3'}`}>
            {s.provider === 'tailscale' && s.appUrl ? s.appUrl : 'Private network · no domain needed'}
          </div>
        </div>
        {s.provider === 'tailscale' && chip}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
      <div
        className={`opt${s.provider === 'cloudflare' ? ' on' : ''}`}
        style={{ alignItems: 'center' }}
        onClick={onSetup}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSetup()}
      >
        <span className={`radio${s.provider === 'cloudflare' ? ' on' : ''}`} />
        <div className="grow" style={{ minWidth: 0 }}>
          <b>Cloudflare Tunnel + Access</b>
          <div className={`xs ell ${s.provider === 'cloudflare' && s.appUrl ? 'mono t2' : 't3'}`}>
            {s.provider === 'cloudflare' && s.appUrl ? s.appUrl : 'Not set up · needs a domain on Cloudflare'}
          </div>
        </div>
        {s.provider === 'cloudflare' && chip}
      </div>
      {s.state === 'error' && s.error && <div className="chip bad wrap">{s.error}</div>}
      {s.warning && <div className="t3 xs">{s.warning}</div>}

      <div className="sh3">
        <b>Paired devices</b>
        <span className="sp" />
        <button type="button" className="btn sm pri" onClick={onPair} data-testid="pair-btn">
          <Icon name="qr" size="s" />
          Pair a device…
        </button>
      </div>
      <div className="card" style={{ overflow: 'hidden' }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Device</th>
              <th>Paired</th>
              <th>Last seen</th>
              <th>Push</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {devices.list.map((d) => (
              <tr key={d.id} data-testid="device-row">
                <td>
                  <span className="row">
                    <Icon name={d.kind === 'installed-app' ? 'phone' : 'monitor'} size="s" />
                    <b>{d.name}</b>
                    <span className="t3">{d.kind === 'installed-app' ? 'installed app' : 'browser'}</span>
                  </span>
                </td>
                <td>{ago(d.createdAt)}</td>
                <td>
                  {d.connected ? (
                    <span className="row">
                      <span className="dot ok" />
                      now
                    </span>
                  ) : (
                    ago(d.lastSeenAt)
                  )}
                </td>
                <td>{d.push ? 'on' : 'off'}</td>
                <td style={{ textAlign: 'right' }}>
                  <button type="button" className="btn sm ghost danger" onClick={() => setRevoke(d)}>
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
            {!devices.list.length && (
              <tr>
                <td colSpan={5} className="t3">
                  No paired devices yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="t3 xs">Each device has its own token. Phones never get a terminal or the editor.</div>

      {revoke && (
        <div className="veil" data-testid="revoke-modal">
          <div
            className="modal"
            style={{ width: 440 }}
            role="alertdialog"
            aria-label={`Revoke ${revoke.name}`}
          >
            <div className="hd">
              <div className="glyph bad" style={{ width: 36, height: 36, borderRadius: 11 }}>
                <Icon name={revoke.kind === 'installed-app' ? 'phone' : 'monitor'} />
              </div>
              <span className="ttl">Revoke “{revoke.name}”?</span>
            </div>
            <div className="bd t2 sm">
              It is disconnected now and stops getting notifications. Pairing it again needs a new code.
            </div>
            <div className="ft">
              <button type="button" className="btn" onClick={() => setRevoke(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn danger fillb"
                onClick={doRevoke}
                data-testid="revoke-confirm"
              >
                Revoke
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
