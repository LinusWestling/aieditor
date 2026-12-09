import {
  type AgentBackendInfo,
  APP_NAME,
  PROVIDERS,
  type ProviderId,
  type ThemePref,
} from '@aieditor/shared';
import { useEffect } from 'react';
import { useRpc } from '../api/hooks.ts';
import { Avatar, Icon } from '../design/Icon.tsx';
import {
  ConnectButtons,
  type ConnectState,
  connectState,
  loginCommandFor,
  statusText,
  useConnect,
} from '../features/agents/AgentConnect.tsx';
import { useAgents } from '../features/settings/useAgents.ts';
import { fmtMoney, roundPct } from '../features/usage/format.ts';
import { Meter } from '../features/usage/UsagePanel.tsx';
import { useUsage } from '../features/usage/useUsage.ts';
import { useApp } from '../state/app.tsx';
import { desktop, hint } from '../state/desktop.ts';
import { overlays } from './overlays.ts';
import { useUpdate } from './useUpdate.ts';

const ORDER: ProviderId[] = ['claude', 'codex', 'gemini', 'kimi'];

/** The one backend that speaks for a provider: the one in use, else any signed in, else the one to fix. */
function pickBackend(
  agents: AgentBackendInfo[],
  provider: ProviderId,
  inUse: string | undefined,
): AgentBackendInfo | undefined {
  const mine = agents.filter((a) => a.provider === provider);
  return (
    mine.find((a) => a.backend === inUse && connectState(a) === 'ok') ??
    mine.find((a) => connectState(a) === 'ok') ??
    mine.find((a) => a.installed && loginCommandFor(a)) ??
    mine.find((a) => a.installed) ??
    mine[0]
  );
}

const PILL: Record<ConnectState, { text: string; tone: string }> = {
  ok: { text: 'Signed in', tone: 'ac' },
  'signed-out': { text: 'Not signed in', tone: 'warn' },
  expired: { text: 'Login expired', tone: 'warn' },
  unknown: { text: 'Not confirmed', tone: 'warn' },
  'no-cli-login': { text: 'No API key', tone: 'warn' },
  missing: { text: 'Not installed', tone: '' },
};

/** sh-profile (D31): the account panel. Computer, agents (status + one action), devices, theme, app actions. */
export function ProfileMenu({ onClose }: { onClose: () => void }) {
  const { api, theme, setTheme } = useApp();
  const { usage, refresh } = useUsage();
  // The daemon probes logins once at start: opening the menu re-reads them (a CLI installed or signed in since).
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per open
  useEffect(() => {
    void refresh().catch(() => {});
  }, []);
  const { agents, recheck } = useAgents();
  const connect = useConnect(recheck);
  const devices = useRpc('devices.list', api.role === 'desktop' ? {} : null);
  const update = useUpdate();
  const themes: Array<[ThemePref, string, string]> = [
    ['system', 'monitor', 'System'],
    ['dark', 'moon', 'Dark'],
    ['light', 'sun', 'Light'],
  ];
  const isDesktop = api.role === 'desktop';
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };
  return (
    <div className="pop acct" data-testid="profile-menu">
      <div className="acct-sec acct-hd">
        <span className="me-btn" style={{ width: 40, height: 40, flex: 'none' }}>
          <span className="ring" />
          <span className="face">
            <Icon name="user" />
          </span>
        </span>
        <div style={{ minWidth: 0 }}>
          <b className="ell" style={{ display: 'block' }}>
            {api.app?.hostname ?? 'This computer'}
          </b>
          <div className="t3 xs ell">
            {APP_NAME} {api.app?.version} · no {APP_NAME} account
          </div>
        </div>
      </div>

      <div className="acct-sec">
        <div className="row">
          <span className="cap grow">Agents</span>
          <button
            type="button"
            className="btn sm ghost"
            disabled={connect.checking}
            title="Check every agent again"
            onClick={() => void connect.check()}
          >
            <Icon name="refresh" size="s" />
            Re-check
          </button>
          {isDesktop && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={go(() => overlays.openSettings('agents'))}
            >
              Manage
            </button>
          )}
        </div>
        {ORDER.map((p) => {
          const u = usage.find((x) => x.provider === p);
          const info = agents ? pickBackend(agents, p, u?.backend) : undefined;
          // Without agent detection (not implemented yet) fall back to what the usage store knows.
          const state: ConnectState = agents
            ? connectState(info)
            : u?.login.status === 'signed-in'
              ? 'ok'
              : u?.login.status === 'signed-out'
                ? 'signed-out'
                : u?.login.status === 'expired'
                  ? 'expired'
                  : 'unknown';
          const pill = PILL[state];
          const plan = info?.login.plan ?? u?.login.plan;
          const multi = PROVIDERS[p].backends.length > 1;
          const w = state === 'ok' ? (u?.windows.filter((x) => x.usedPct !== null).slice(0, 2) ?? []) : [];
          const spend =
            state === 'ok' && !w.length && u?.spend?.month !== undefined && u.spend.budget
              ? u.spend
              : undefined;
          return (
            <div key={p} className="acct-ag" data-testid={`prov-${p}`}>
              <Avatar provider={p} size="l" />
              <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                <div className="row" style={{ minHeight: 28 }}>
                  <b className="sm ell grow">{PROVIDERS[p].label}</b>
                  {info && state !== 'ok' && (
                    <ConnectButtons info={info} connect={connect} compact onSignIn={onClose} />
                  )}
                </div>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <span
                    className={`chip${pill.tone ? ` ${pill.tone}` : ''}`}
                    title={info ? `${info.backend} · ${statusText(info)}` : undefined}
                  >
                    <span
                      className={`dot ${state === 'ok' ? 'ok' : state === 'missing' ? 'idle' : 'warn'}`}
                    />
                    {pill.text}
                    {state === 'ok' && plan ? ` · ${plan}` : ''}
                  </span>
                  {state === 'ok' && multi && info && (
                    <span className="t3 xs">
                      via{' '}
                      {info.backend === 'claude-native' ? 'native login' : info.backend.replace('-acp', '')}
                    </span>
                  )}
                </div>
                {w.map((x) => (
                  <Meter key={x.id} label={x.label} pct={x.usedPct} resets={x.resetsAt} provider={p} />
                ))}
                {spend && spend.month !== undefined && spend.budget ? (
                  <div className="mline">
                    <span>month</span>
                    <span
                      className="meter p"
                      style={{
                        ['--v' as string]: `${Math.min(100, (spend.month / spend.budget) * 100)}%`,
                        ['--pc' as string]: `var(--p-${{ claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' }[p]})`,
                      }}
                    />
                    <b>{roundPct((spend.month / spend.budget) * 100)}%</b>
                    <span className="rs">
                      {spend.today !== undefined ? fmtMoney(spend.today, spend.currency) : ''}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="acct-sec">
        <div className="row">
          <span className="cap grow">Devices</span>
          {isDesktop && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={go(() => overlays.openSettings('remote'))}
            >
              <Icon name="plus" size="s" />
              Pair
            </button>
          )}
        </div>
        {(devices.data ?? []).map((d) => (
          <button type="button" key={d.id} className="it" onClick={go(() => overlays.openSettings('remote'))}>
            <Icon name={d.kind === 'installed-app' ? 'phone' : 'monitor'} size="s" />
            <span className="sm ell">
              {d.name} · {d.kind === 'installed-app' ? 'installed app' : 'browser'}
            </span>
            <span className="sp" />
            {d.connected && <span className="dot ok" />}
            <span className="t3 xs">
              {d.connected ? 'now' : d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleDateString() : ''}
            </span>
          </button>
        ))}
        {!devices.data?.length && <div className="t3 sm">No paired devices</div>}
      </div>

      <div className="acct-sec">
        <div className="row">
          <span className="sm grow">Theme</span>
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
      </div>
      {isDesktop && (
        <div className="acct-sec" style={{ gap: 2, paddingBlock: 'var(--s2)' }}>
          <button
            type="button"
            className="it"
            onClick={go(() => overlays.openSettings('agents'))}
            data-testid="open-settings"
          >
            <Icon name="gear" size="s" />
            <span className="sm">Settings</span>
            <span className="kbd k">{hint(',')}</span>
          </button>
          <button
            type="button"
            className="it"
            onClick={go(() => {
              desktop?.checkForUpdates?.();
              overlays.setUpdate(true);
            })}
          >
            <Icon name="download" size="s" />
            <span className="sm">Check for updates</span>
            {update.state === 'downloaded' && (
              <span className="chip ac k" style={{ height: 20 }}>
                {update.version} ready
              </span>
            )}
          </button>
          <button
            type="button"
            className="it"
            onClick={go(() => overlays.setQuit(true))}
            data-testid="quit-btn"
          >
            <Icon name="power" size="s" />
            <span className="sm">Quit {APP_NAME}</span>
            <span className="kbd k">{hint('Q')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
