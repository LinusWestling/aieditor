import type { RemoteProviderId } from '@aieditor/shared';
import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { PairPanel } from './PairPanel.tsx';
import { RemoteSettings as RemoteSettingsBody } from './RemoteSettings.tsx';
import { RemoteSetup } from './RemoteSetup.tsx';
import './remote.css';

/**
 * Contract with W7's Settings page: st-remote + st-revoke body only (no side nav, no page title).
 * Setup and pairing open in place, with a Back link.
 */
export function RemoteSettings() {
  const [view, setView] = useState<'settings' | 'setup' | 'pair'>('settings');
  const [setupProvider, setSetupProvider] = useState<RemoteProviderId>();
  const setup = (provider?: RemoteProviderId) => {
    setSetupProvider(provider);
    setView('setup');
  };
  if (view === 'settings') return <RemoteSettingsBody onPair={() => setView('pair')} onSetup={setup} />;
  const back = () => setView('settings');
  return (
    <div className="stack rsub">
      <button type="button" className="btn sm ghost rback" onClick={back}>
        <Icon name="cl" size="s" />
        {view === 'pair' ? 'Pair your phone' : 'Remote access'}
      </button>
      {view === 'pair' ? (
        <PairPanel />
      ) : (
        <RemoteSetup
          initialProvider={setupProvider}
          onDone={back}
          onSkip={back}
          onPair={() => setView('pair')}
        />
      )}
    </div>
  );
}
