import { useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { PairPanel } from './PairPanel.tsx';
import { RemoteSettings as RemoteSettingsBody } from './RemoteSettings.tsx';
import { RemoteSetup } from './RemoteSetup.tsx';

/**
 * Contract with W7's Settings page: st-remote + st-revoke body only (no side nav, no page title).
 * Setup and pairing open in place, with a Back link.
 */
export function RemoteSettings() {
  const [view, setView] = useState<'settings' | 'setup' | 'pair'>('settings');
  if (view === 'settings')
    return <RemoteSettingsBody onPair={() => setView('pair')} onSetup={() => setView('setup')} />;
  const back = () => setView('settings');
  return (
    <div className="stack" style={{ gap: 'var(--s3)' }}>
      <button type="button" className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={back}>
        <Icon name="cl" size="s" />
        {view === 'pair' ? 'Pair your phone' : 'Remote access'}
      </button>
      {view === 'pair' ? <PairPanel /> : <RemoteSetup onDone={back} onSkip={back} />}
    </div>
  );
}
