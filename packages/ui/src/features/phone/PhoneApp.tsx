import { useEffect, useRef, useState } from 'react';
import { DEVICE_TOKEN_KEY } from '../../api/client.ts';
import { useApp } from '../../state/app.tsx';
import { keyboardOccludesPhone } from './logic.ts';
import { ConfirmPage, InstallPage, OfflinePage, PairPage, RevokedPage, rememberHost } from './PhoneGate.tsx';
import { PhoneMain } from './PhoneMain.tsx';
import { registerSw, resyncPush } from './push.ts';
import './phone.css';

type Phase = 'install' | 'pair' | 'confirm' | 'main';

/**
 * The companion PWA (D6): every window without a desktop token. Install page → pair (typed code
 * + word check) → notifications → the three tabs. Revoked and offline states replace the app.
 */
export function PhoneApp() {
  const { api, conn, toastMsg } = useApp();
  const paired = () => !!localStorage.getItem(DEVICE_TOKEN_KEY);
  const [phase, setPhase] = useState<Phase>(() =>
    location.pathname === '/install' && !paired() ? 'install' : paired() ? 'main' : 'pair',
  );
  const hadToken = useRef(paired());
  const appRef = useRef<HTMLDivElement>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('phone-ui');
    registerSw();
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const app = appRef.current;
    if (!viewport || !app) return;
    // On iOS the keyboard resizes and can pan the visual viewport without resizing 100dvh.
    function fitVisibleViewport() {
      if (!viewport || !app) return;
      const keyboard = keyboardOccludesPhone(window.innerHeight, viewport.height, viewport.scale);
      app.toggleAttribute('data-keyboard', keyboard);
      if (keyboard) {
        app.style.setProperty('--phone-height', `${viewport.height}px`);
        app.style.setProperty('--phone-top', `${viewport.offsetTop}px`);
      } else {
        app.style.removeProperty('--phone-height');
        app.style.removeProperty('--phone-top');
      }
    }
    fitVisibleViewport();
    viewport.addEventListener('resize', fitVisibleViewport);
    viewport.addEventListener('scroll', fitVisibleViewport);
    return () => {
      viewport.removeEventListener('resize', fitVisibleViewport);
      viewport.removeEventListener('scroll', fitVisibleViewport);
    };
  }, []);
  // Show "offline" only after a short grace, so a quick reconnect doesn't flash it.
  useEffect(() => {
    if (conn === 'open') return setSlow(false);
    const t = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(t);
  }, [conn]);
  useEffect(() => {
    if (conn === 'open' && phase === 'main') resyncPush(api).catch(() => {});
  }, [api, conn, phase]);

  const toPair = () => {
    hadToken.current = false;
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    setPhase('pair');
  };

  rememberHost(api.app?.hostname);
  let body: React.ReactNode;
  const closeCode = api.lastClose?.code;
  if (phase === 'install') body = <InstallPage onOpened={toPair} />;
  else if (phase === 'pair')
    body = (
      <PairPage
        onPaired={() => {
          hadToken.current = true;
          setPhase('confirm');
        }}
      />
    );
  else if (phase === 'confirm') body = <ConfirmPage onDone={() => setPhase('main')} />;
  else if (conn === 'unauthorized' && hadToken.current && (closeCode === 4410 || closeCode === 4401))
    body = <RevokedPage revoked={closeCode === 4410} onPair={toPair} />;
  else if (conn === 'unauthorized' && !paired()) body = <RevokedPage revoked={false} onPair={toPair} />;
  else if (conn !== 'open' && (slow || api.lastOpenAt))
    body = (
      <OfflinePage
        lastSeen={api.lastOpenAt}
        onRetry={() => {
          api.connect();
        }}
      />
    );
  else if (conn !== 'open') body = <div className="pcenter t3 sm">Connecting…</div>;
  else body = <PhoneMain onUnpaired={toPair} />;

  return (
    <div className="phone app" ref={appRef}>
      {phase === 'main' && conn === 'open' ? body : <div className="pbody">{body}</div>}
      {toastMsg && (
        <div className={`toast app ${toastMsg.level} ptoast`} role="status">
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}
