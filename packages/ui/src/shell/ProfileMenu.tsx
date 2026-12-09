import {
  APP_NAME,
  type BackendId,
  PROVIDERS,
  type ProviderId,
  type ProviderUsage,
  type ThemePref,
} from '@aieditor/shared';
import { useEffect } from 'react';
import { useRpc } from '../api/hooks.ts';
import { Avatar, Icon } from '../design/Icon.tsx';
import {
  BACKEND_NAME,
  ConnectButtons,
  connectState,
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

function loginChip(u: ProviderUsage | undefined): { text: string; icon: string; ac: boolean } {
  if (!u || u.login.status === 'unknown') return { text: 'not detected', icon: 'help', ac: false };
  if (u.login.status === 'signed-out') return { text: 'not signed in', icon: 'lock', ac: false };
  if (u.login.status === 'expired') return { text: 'login expired', icon: 'warn', ac: false };
  // An API key has no rate windows: when the CLI reports some, the method is not an API key, so claim nothing.
  if (u.login.method === 'api-key' && !u.windows.some((w) => w.usedPct !== null))
    return { text: 'API key', icon: 'key', ac: false };
  if (u.login.method === 'api-key') return { text: 'signed in', icon: 'check', ac: false };
  if (u.login.method === 'native') return { text: 'native login', icon: 'lock', ac: true };
  return { text: 'signed in', icon: 'check', ac: false };
}

const BACKEND_SHORT: Partial<Record<BackendId, string>> = {
  'claude-native': 'Native',
  'claude-acp': 'ACP',
  'antigravity-acp': 'Antigravity',
  'gemini-cli-acp': 'Gemini CLI',
};
const METHOD_TEXT: Record<string, string> = {
  'api-key': 'API key',
  subscription: 'subscription',
  native: 'subscription',
  enterprise: 'enterprise',
};

/** One chip per signed-in backend when a provider has two (the one in use is highlighted), else one chip. */
function loginChips(
  u: ProviderUsage | undefined,
): { key: string; text: string; icon: string; ac: boolean }[] {
  const many = u?.logins;
  if (!u || !many) return [{ key: 'one', ...loginChip(u) }];
  return many.map((l) => {
    const short = BACKEND_SHORT[l.backend] ?? l.backend;
    const inUse = l.backend === u.backend;
    if (l.status !== 'signed-in')
      return { key: l.backend, text: `${short} · not signed in`, icon: 'lock', ac: false };
    const method = l.method ? (METHOD_TEXT[l.method] ?? l.method) : 'signed in';
    return {
      key: l.backend,
      text: `${short} · ${method}`,
      icon: l.method === 'api-key' ? 'key' : 'check',
      ac: inUse,
    };
  });
}

/** sh-profile (D31): providers with plan/login/usage, paired devices, theme, settings, updates, quit. */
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
        <span className="sp" />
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
          <button type="button" className="btn sm ghost" onClick={go(() => overlays.openSettings('agents'))}>
            Manage
          </button>
        )}
      </div>
      {ORDER.map((p) => {
        const u = usage.find((x) => x.provider === p);
        const chips = loginChips(u);
        const w = u?.windows.filter((x) => x.usedPct !== null).slice(0, 2) ?? [];
        return (
          <div key={p} className="provrow" data-testid={`prov-${p}`}>
            <Avatar provider={p} size="l" />
            <div className="stack" style={{ gap: 4 }}>
              <div className="row">
                <b className="sm">{PROVIDERS[p].label}</b>
                <span className="t3 xs ell">{u?.login.plan ?? ''}</span>
                <span className="sp" />
                {!agents && (
                  <span className="row" style={{ gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {chips.map((chip) => (
                      <span key={chip.key} className={`chip${chip.ac ? ' ac' : ''}`} style={{ height: 20 }}>
                        <Icon name={chip.icon} size="s" />
                        {chip.text}
                      </span>
                    ))}
                  </span>
                )}
              </div>
              {w.length > 0 ? (
                w.map((x) => (
                  <Meter key={x.id} label={x.label} pct={x.usedPct} resets={x.resetsAt} provider={p} />
                ))
              ) : u?.spend?.month !== undefined && u.spend.budget ? (
                <div className="mline">
                  <span>month</span>
                  <span
                    className="meter p"
                    style={{
                      ['--v' as string]: `${Math.min(100, (u.spend.month / u.spend.budget) * 100)}%`,
                      ['--pc' as string]: `var(--p-${{ claude: 'cl', codex: 'cx', gemini: 'gm', kimi: 'km' }[p]})`,
                    }}
                  />
                  <b>{roundPct((u.spend.month / u.spend.budget) * 100)}%</b>
                  <span className="rs">
                    {u.spend.today !== undefined ? fmtMoney(u.spend.today, u.spend.currency) : ''}
                  </span>
                </div>
              ) : (
                <div className="mline">
                  <span>limits</span>
                  <span className="meter na" />
                  <b className="t3">n/a</b>
                  <span className="rs">not reported</span>
                </div>
              )}
              {PROVIDERS[p].backends.map((b) => {
                const info = agents?.find((x) => x.backend === b);
                if (!info) return null;
                const st = connectState(info);
                const inUse = PROVIDERS[p].backends.length > 1 && u?.backend === b && st === 'ok';
                return (
                  <div key={b} className="row xs" style={{ gap: 6 }} data-testid={`conn-${b}`}>
                    <span className={`dot ${st === 'ok' ? 'ok' : st === 'missing' ? 'idle' : 'warn'}`} />
                    <span
                      className="ell"
                      style={{ minWidth: 0, flex: '1 1 0' }}
                      title={`${BACKEND_NAME[b]} · ${statusText(info)}`}
                    >
                      <span
                        className={inUse ? undefined : 't2'}
                        style={inUse ? { color: 'var(--ac)' } : undefined}
                      >
                        {BACKEND_NAME[b]}
                      </span>{' '}
                      <span className="t3">{statusText(info)}</span>
                      {inUse && <span className="t3"> · in use</span>}
                    </span>
                    {st !== 'ok' && (
                      <ConnectButtons info={info} connect={connect} compact onSignIn={onClose} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <hr className="d" />
      <div className="row" style={{ padding: 'var(--s1) var(--s2)' }}>
        <span className="cap">Paired devices</span>
        <span className="sp" />
        {isDesktop && (
          <button type="button" className="btn sm ghost" onClick={go(() => overlays.openSettings('remote'))}>
            <Icon name="plus" size="s" />
            Pair
          </button>
        )}
      </div>
      {(devices.data ?? []).map((d) => (
        <button type="button" key={d.id} className="it" onClick={go(() => overlays.openSettings('remote'))}>
          <Icon name={d.kind === 'installed-app' ? 'phone' : 'monitor'} size="s" />
          <span className="sm">
            {d.name} · {d.kind === 'installed-app' ? 'installed app' : 'browser'}
          </span>
          <span className="sp" />
          {d.connected && <span className="dot ok" />}
          <span className="t3 xs">
            {d.connected ? 'now' : d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleDateString() : ''}
          </span>
        </button>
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
      {isDesktop && (
        <>
          <hr className="d" />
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
        </>
      )}
    </div>
  );
}
