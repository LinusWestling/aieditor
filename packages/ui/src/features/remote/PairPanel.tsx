import { APP_NAME, type PairingCode } from '@aieditor/shared';
import { useCallback, useEffect, useState } from 'react';
import { useEvent } from '../../api/hooks.ts';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { QrCode } from './QrCode.tsx';
import { usePendingPairings, useRemoteStatus } from './useRemote.ts';

export const fmtCode = (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`;
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * ob-pair: QR to the install page, the one-time code, and the word check. The code is cancelled
 * when this panel closes, so a code never outlives the screen that shows it.
 */
export function PairPanel({ onPaired }: { onPaired?: (name: string) => void }) {
  const { api, toast } = useApp();
  const remote = useRemoteStatus();
  const pending = usePendingPairings();
  const [code, setCode] = useState<PairingCode | null>(null);
  const [now, setNow] = useState(Date.now());
  const [paired, setPaired] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fresh = useCallback(() => {
    api.call('pairing.start', {}).then(setCode, (e: Error) => toast(e.message, 'error'));
  }, [api, toast]);

  useEffect(() => {
    fresh();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      api.call('pairing.cancel', {}).catch(() => {});
    };
  }, [api, fresh]);

  useEvent('pairing.resolved', (r) => {
    if (r.outcome === 'expired') toast('The phone waited too long. Start again.', 'error');
  });

  const left = code ? new Date(code.expiresAt).getTime() - now : 0;
  const expired = !!code && left <= 0;
  const p = pending[0];

  const answer = async (accept: boolean) => {
    if (!p) return;
    setBusy(true);
    try {
      await api.call('pairing.confirm', { pairingId: p.pairingId, accept });
      if (accept) {
        setPaired(p.deviceName);
        onPaired?.(p.deviceName);
      } else fresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (paired)
    return (
      <div className="stack" style={{ gap: 'var(--s3)', alignItems: 'flex-start' }} data-testid="pair-done">
        <div className="ck">
          <span className="ic ok">
            <Icon name="check" size="s" />
          </span>
          <b>{paired}</b>&nbsp;is paired
        </div>
        <div className="t3 sm">It can be revoked any time in Settings → Remote access &amp; devices.</div>
      </div>
    );

  return (
    <div className="stack" style={{ gap: 'var(--s3)' }} data-testid="pair-panel">
      {remote.state !== 'on' && (
        <div className="chip warn" style={{ alignSelf: 'flex-start' }}>
          <Icon name="warn" size="s" />
          Remote access is off: only a browser on this computer can reach {APP_NAME}.
        </div>
      )}
      <div className="row" style={{ gap: 'var(--s8)', alignItems: 'flex-start' }}>
        <div className="qrbox">{code ? <QrCode text={code.installUrl} /> : <div className="qr-ph" />}</div>
        <div className="stack grow" style={{ gap: 'var(--s4)' }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <span className="badge">1</span>
            <div className="sm">
              Scan with the phone camera and <b>Add to Home Screen</b>. This code only opens the install page.
              {code && <div className="mono xs t3 ell">{code.installUrl}</div>}
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <span className="badge">2</span>
            <div className="stack sm" style={{ gap: 'var(--s2)' }}>
              Open {APP_NAME} from the Home Screen, then type
              <div className="row">
                <span
                  className={`mono${expired ? ' t3' : ''}`}
                  style={{
                    fontSize: 22,
                    letterSpacing: '.06em',
                    textDecoration: expired ? 'line-through' : undefined,
                  }}
                  data-testid="pair-code"
                >
                  {code ? fmtCode(code.code) : '···· ····'}
                </span>
                {code && !expired && (
                  <span className="chip">
                    <Icon name="clock" size="s" />
                    {mmss(left)}
                  </span>
                )}
                {expired && (
                  <button type="button" className="btn sm" onClick={fresh}>
                    <Icon name="refresh" size="s" />
                    New code
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <span className="badge">3</span>
            <div className="stack sm" style={{ gap: 'var(--s2)' }}>
              {p
                ? 'Check this computer and the phone show the same words'
                : 'After you type the code, this screen and the phone show the same words. Check they match.'}
              {p ? (
                <>
                  <div className="t3 xs">
                    {p.deviceName} · {p.kind === 'installed-app' ? 'installed app' : 'browser'}
                  </div>
                  <div className="words" data-testid="pair-words">
                    {p.words.map((w, i) => (
                      <span key={w + String(i)} style={{ display: 'contents' }}>
                        {i > 0 && <i />}
                        {w}
                      </span>
                    ))}
                  </div>
                  <div className="acts">
                    <button type="button" className="btn pri" disabled={busy} onClick={() => answer(true)}>
                      Words match · pair
                    </button>
                    <button type="button" className="btn ghost" disabled={busy} onClick={() => answer(false)}>
                      They don’t match
                    </button>
                  </div>
                </>
              ) : (
                <div className="ck t3">
                  <span className="ic todo" />
                  Waiting for the phone…
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
