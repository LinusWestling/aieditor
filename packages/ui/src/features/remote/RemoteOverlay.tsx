import { useEffect, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { PairPanel } from './PairPanel.tsx';
import { RemoteSettings } from './RemoteSettings.tsx';
import { RemoteSetup } from './RemoteSetup.tsx';
import './remote.css';

export type RemoteView = 'settings' | 'setup' | 'pair';
const EVT = 'remote:open';

/** Open the remote overlay from anywhere (pill, palette, profile menu). */
export function openRemote(view: RemoteView = 'settings'): void {
  window.dispatchEvent(new CustomEvent<RemoteView>(EVT, { detail: view }));
}

/**
 * Desktop host for st-remote / ob-remote / ob-pair until W7's Settings page and onboarding mount
 * `RemoteSettings`, `RemoteSetup` and `PairPanel` themselves. Mounted once in the shell.
 */
export function RemoteOverlay() {
  const [view, setView] = useState<RemoteView | null>(null);
  useEffect(() => {
    const on = (e: Event) => setView((e as CustomEvent<RemoteView>).detail);
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  useEffect(() => {
    if (!view) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setView(null);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [view]);
  if (!view) return null;
  const title =
    view === 'pair' ? 'Pair your phone' : view === 'setup' ? 'Remote access' : 'Remote access & devices';
  return (
    <div
      className="veil"
      onMouseDown={(e) => e.target === e.currentTarget && setView(null)}
      data-testid="remote-overlay"
    >
      <div className="modal rmodal" role="dialog" aria-label={title}>
        <div className="hd">
          {view !== 'settings' && (
            <button
              type="button"
              className="btn icon sm ghost"
              title="Back"
              onClick={() => setView('settings')}
            >
              <Icon name="cl" size="s" />
            </button>
          )}
          <span className="ttl">{title}</span>
          <span className="sp" />
          <button type="button" className="btn icon sm ghost" title="Close" onClick={() => setView(null)}>
            <Icon name="x" size="s" />
          </button>
        </div>
        <div className="bd">
          {view === 'settings' && (
            <RemoteSettings onPair={() => setView('pair')} onSetup={() => setView('setup')} />
          )}
          {view === 'setup' && (
            <RemoteSetup onDone={() => setView('settings')} onSkip={() => setView('settings')} />
          )}
          {view === 'pair' && <PairPanel />}
        </div>
      </div>
    </div>
  );
}
