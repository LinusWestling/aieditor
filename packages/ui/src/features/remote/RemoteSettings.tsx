import { APP_NAME, type PairedDevice, type RemoteProviderId } from '@aieditor/shared';
import { useState } from 'react';
import { useAction } from '../../api/action.ts';
import { Dot } from '../../design/Dot.tsx';
import { Icon } from '../../design/Icon.tsx';
import { ConfirmModal } from '../../design/Modal.tsx';
import { ago, useDevices, useRemoteStatus } from '../../domains/remote/data.ts';
import { useApp } from '../../state/app.tsx';
import './remote.css';

/**
 * st-remote + st-revoke: provider, reachability, the device list with revoke. Exported for W7's
 * Settings page ("Remote access & devices").
 */
export function RemoteSettings({
  onPair,
  onSetup,
}: {
  onPair: () => void;
  onSetup: (provider?: RemoteProviderId) => void;
}) {
  const { api, toast } = useApp();
  const s = useRemoteStatus();
  const devices = useDevices();
  const [revoke, setRevoke] = useState<PairedDevice | null>(null);
  const on = s.state === 'on' || s.state === 'starting';
  const keepsAwake = api.app?.platform === 'darwin' || api.app?.platform === 'win32';

  const [toggle] = useAction(async () => {
    if (on) await api.call('remote.disable', {});
    else if (s.provider === 'tailscale' && s.state === 'error') onSetup('tailscale');
    else if (s.provider) await api.call('remote.enable', { provider: s.provider });
    else onSetup();
  });
  const [runRevoke, revoking] = useAction(async (d: PairedDevice) => {
    await api.call('devices.revoke', { deviceId: d.id });
    toast(`${d.name} revoked`);
  });
  const doRevoke = async () => {
    if (!revoke) return;
    await runRevoke(revoke);
    setRevoke(null);
  };
  const chip =
    s.state === 'on' ? (
      <span className="chip ac">
        <Dot tone="ok" />
        reachable
      </span>
    ) : s.state === 'starting' ? (
      <span className="chip">
        <Dot tone="run" />
        starting
      </span>
    ) : s.state === 'error' ? (
      <span className="chip bad">
        <Dot tone="err" />
        error
      </span>
    ) : (
      <span className="chip">off</span>
    );

  return (
    <div className="stack rset" data-testid="remote-settings">
      <div className="sh3">
        <b>Remote access</b>
        <span className="sp" />
        <button
          type="button"
          className="row sm t2 btn ghost sm"
          onClick={() => void toggle()}
          aria-pressed={on}
          data-testid="remote-toggle"
        >
          <span className={`tog${on ? ' on' : ''}`} />
          {on ? `On while ${APP_NAME} is open` : 'Off'}
        </button>
      </div>
      {on && keepsAwake && (
        <div className="t3 xs">
          This computer won’t sleep when idle; the screen can still turn off and lock. Choosing Sleep, closing
          the lid or signing out can still cut access.
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
      <div
        className={`opt${s.provider === 'tailscale' ? ' on' : ''}`}
        onClick={() => onSetup('tailscale')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onSetup('tailscale');
        }}
      >
        <span className={`radio${s.provider === 'tailscale' ? ' on' : ''}`} />
        <div className="grow">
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
        onClick={() => onSetup('cloudflare')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onSetup('cloudflare');
        }}
      >
        <span className={`radio${s.provider === 'cloudflare' ? ' on' : ''}`} />
        <div className="grow">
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
      <div className="card">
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
                      <Dot tone="ok" />
                      now
                    </span>
                  ) : (
                    ago(d.lastSeenAt)
                  )}
                </td>
                <td>{d.push ? 'on' : 'off'}</td>
                <td className="end">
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
        <ConfirmModal
          title={`Revoke “${revoke.name}”?`}
          body="It is disconnected now and stops getting notifications. Pairing it again needs a new code."
          glyph={revoke.kind === 'installed-app' ? 'phone' : 'monitor'}
          glyphTone="bad"
          confirmLabel="Revoke"
          danger
          busy={revoking}
          onConfirm={() => void doRevoke()}
          onCancel={() => setRevoke(null)}
          testId="revoke-modal"
          confirmTestId="revoke-confirm"
        />
      )}
    </div>
  );
}
