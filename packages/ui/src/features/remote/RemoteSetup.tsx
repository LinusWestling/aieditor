import { APP_NAME, type RemoteProviderId, type RemoteSetupStep } from '@aieditor/shared';
import { useState } from 'react';
import { useAction } from '../../api/action.ts';
import { Icon } from '../../design/Icon.tsx';
import { useProviders, useRemoteStatus } from '../../domains/remote/data.ts';
import { useApp } from '../../state/app.tsx';
import './remote.css';

type Choice = RemoteProviderId | 'none';

function Ck({ state, children }: { state: 'ok' | 'run' | 'todo' | 'bad'; children: React.ReactNode }) {
  return (
    <div className={`ck${state === 'todo' ? ' t3' : ''}`}>
      {state === 'ok' && (
        <span className="ic ok">
          <Icon name="check" size="s" />
        </span>
      )}
      {state === 'run' && <span className="ic run" />}
      {state === 'todo' && <span className="ic todo" />}
      {state === 'bad' && (
        <span className="ic bad">
          <Icon name="x" size="s" />
        </span>
      )}
      <span>{children}</span>
    </div>
  );
}

const CF_STEPS: Array<[RemoteSetupStep, string]> = [
  ['login', 'Signed in to Cloudflare in your browser'],
  ['tunnel', 'Named tunnel'],
  ['dns', 'DNS for the app and preview hostnames'],
  ['access-test', 'Test: a request without sign-in must be refused'],
  ['serve', 'Tunnel open to the app'],
];

/**
 * ob-remote + ob-remote-cf: pick a provider; shows what was found on this computer. Never
 * installs anything: missing CLIs get a link-free, plain instruction. W7's onboarding mounts it.
 */
/**
 * ob-remote / ob-remote-cf. `bare`: body only, for a host that renders its own title and
 * Back/Continue footer (onboarding); the provider actions (Turn on, Set up) stay in the body.
 */
export function RemoteSetup({
  onDone,
  onSkip,
  bare = false,
}: {
  onDone: () => void;
  onSkip?: () => void;
  bare?: boolean;
}) {
  const { api } = useApp();
  const status = useRemoteStatus();
  const providers = useProviders();
  const ts = providers.info.tailscale;
  const cf = providers.info.cloudflare;
  // Until the person picks, follow what is on this computer: a ready Tailscale, else "Not now".
  const [picked, setChoice] = useState<Choice | null>(null);
  const choice: Choice = picked ?? status.provider ?? (ts?.ready && ts.httpsReady ? 'tailscale' : 'none');
  const [cfView, setCfView] = useState(false);
  const [host, setHost] = useState('');
  const [email, setEmail] = useState('');

  const [enable] = useAction(async (provider: RemoteProviderId) => {
    await api.call('remote.enable', {
      provider,
      ...(provider === 'cloudflare'
        ? { hostname: host.trim(), ...(email.trim() ? { accessEmail: email.trim() } : {}) }
        : {}),
    });
  });

  const tsOn = status.provider === 'tailscale' && status.state === 'on';
  const cfOn = status.provider === 'cloudflare' && status.state === 'on';
  const starting = status.state === 'starting';

  if (cfView) {
    const stepIdx = (s?: RemoteSetupStep) => CF_STEPS.findIndex(([k]) => k === s);
    const cur = status.provider === 'cloudflare' ? stepIdx(status.step) : -1;
    const failed = status.provider === 'cloudflare' && status.state === 'error';
    const st = (i: number, key: RemoteSetupStep): 'ok' | 'run' | 'todo' | 'bad' => {
      if (cfOn) return 'ok';
      if (key === 'login' && cf?.ready && cur < 0) return 'ok';
      if (cur < 0) return failed && i === 0 ? 'bad' : 'todo';
      if (i < cur) return 'ok';
      if (i === cur) return failed ? 'bad' : 'run';
      return 'todo';
    };
    return (
      <div className="stack rsetup" data-testid="remote-setup-cf">
        <div>
          <div className={bare ? 'lg' : 'xxl'}>Cloudflare Tunnel + Access</div>
          <div className="t2 sub">Needs a domain whose DNS is on Cloudflare.</div>
        </div>
        <label className="field">
          <span className="lbl">Hostname</span>
          <span className="in mono">
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="code.example.com"
              autoCapitalize="none"
              spellCheck={false}
            />
          </span>
        </label>
        <label className="field">
          <span className="lbl">Allowed email</span>
          <span className="in">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              type="email"
            />
          </span>
        </label>
        <div className="card pad stack">
          <Ck state={cf?.installed ? 'ok' : 'bad'}>
            <span className="mono">cloudflared</span>{' '}
            {cf?.installed ? `found${cf.version ? ` · ${cf.version}` : ''}` : 'not installed'}
          </Ck>
          {CF_STEPS.map(([key, label], i) => (
            <Ck key={key} state={st(i, key)}>
              {label}
            </Ck>
          ))}
          <Ck state={cfOn ? 'ok' : 'todo'}>
            Access policy: only {email.trim() || status.accessEmail || 'the allowed email'} (set it up in
            Cloudflare Zero Trust)
          </Ck>
        </div>
        {status.provider === 'cloudflare' && status.actionUrl && (
          <div className="chip warn">
            Finish in your browser: <span className="mono xs ell">{status.actionUrl}</span>
          </div>
        )}
        {failed && <div className="chip bad fit">{status.error}</div>}
        {!cf?.installed && (
          <div className="t2 sm">
            Install <span className="mono">cloudflared</span> from Cloudflare’s site or your package manager,
            then{' '}
            <button type="button" className="btn sm ghost" onClick={providers.reload}>
              check again
            </button>
          </div>
        )}
        <div className="t3 sm">The tunnel stays closed until the Access test passes.</div>
        <div className={bare ? 'row end' : 'ft'}>
          <button type="button" className={`btn ghost${bare ? '' : ' lg'}`} onClick={() => setCfView(false)}>
            Back
          </button>
          {cfOn ? (
            bare ? (
              <span className="chip ok">Remote access is on</span>
            ) : (
              <button type="button" className="btn pri lg" onClick={onDone}>
                Continue
              </button>
            )
          ) : (
            <button
              type="button"
              className={`btn pri${bare ? '' : ' lg'}`}
              disabled={!cf?.installed || !host.trim() || starting}
              onClick={() => void enable('cloudflare')}
            >
              {starting && status.provider === 'cloudflare' ? 'Setting up…' : failed ? 'Try again' : 'Set up'}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="stack rsetup" data-testid="remote-setup">
      {!bare && (
        <div>
          <div className="xxl">Reach it from your phone</div>
          <div className="t2 sub">Optional. Works only while {APP_NAME} is open on this computer.</div>
        </div>
      )}
      <div className="stack rsetup" role="radiogroup" aria-label="How your phone reaches this computer">
        {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
        <div
          className={`opt${choice === 'tailscale' ? ' on' : ''}`}
          onClick={() => setChoice('tailscale')}
          role="radio"
          aria-checked={choice === 'tailscale'}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            setChoice('tailscale');
          }}
        >
          <span className={`radio${choice === 'tailscale' ? ' on' : ''}`} />
          <div className="grow stack">
            <div className="row">
              <b>Tailscale</b>
              <span className="chip">no domain needed</span>
            </div>
            <div className="t3 sm">
              Private network. Install Tailscale on this computer and on your phone.
            </div>
            {providers.loading && !ts ? (
              <Ck state="run">Looking for Tailscale…</Ck>
            ) : !ts?.installed ? (
              <>
                <Ck state="bad">Tailscale is not installed on this computer</Ck>
                <div className="t3 xs">
                  Install it from tailscale.com (the standalone app is recommended on macOS), sign in, then{' '}
                  <button type="button" className="btn sm ghost" onClick={providers.reload}>
                    check again
                  </button>
                </div>
              </>
            ) : (
              <>
                <Ck state={ts.ready ? 'ok' : 'bad'}>
                  {ts.ready ? (
                    <>
                      Tailscale running · <span className="mono">{ts.hostname}</span>
                    </>
                  ) : (
                    (ts.problem ?? 'Tailscale is not running')
                  )}
                </Ck>
                <Ck state={ts.httpsReady ? 'ok' : 'todo'}>
                  HTTPS certificate {ts.httpsReady ? 'ready' : 'not enabled'} (needed for the installed app
                  and push)
                </Ck>
              </>
            )}
            <div className="t3 xs">
              HTTPS certificates publish this machine and tailnet name in public Certificate Transparency
              logs.
            </div>
            {status.provider === 'tailscale' && status.state === 'error' && (
              <div className="chip bad">{status.error}</div>
            )}
            {status.provider === 'tailscale' && status.actionUrl && (
              <div className="chip warn">
                Allow Serve in the Tailscale admin console:{' '}
                <span className="mono xs ell">{status.actionUrl}</span>
              </div>
            )}
          </div>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
        <div
          className={`opt${choice === 'cloudflare' ? ' on' : ''}`}
          onClick={() => setChoice('cloudflare')}
          role="radio"
          aria-checked={choice === 'cloudflare'}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            setChoice('cloudflare');
          }}
        >
          <span className={`radio${choice === 'cloudflare' ? ' on' : ''}`} />
          <div className="grow">
            <div className="row">
              <b>Cloudflare Tunnel + Access</b>
              <span className="chip">your own domain</span>
            </div>
            <div className="t3 sm">
              Any browser, no VPN app. Internet-facing, protected by an Access policy for your email.
            </div>
          </div>
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: the card holds its own buttons, so it can't be a <button> or <input> */}
        <div
          className={`opt${choice === 'none' ? ' on' : ''}`}
          onClick={() => setChoice('none')}
          role="radio"
          aria-checked={choice === 'none'}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            setChoice('none');
          }}
        >
          <span className={`radio${choice === 'none' ? ' on' : ''}`} />
          <div className="grow">
            <b>Not now</b>
            <div className="t3 sm">Desktop only. Turn it on later in Settings.</div>
          </div>
        </div>
      </div>
      {bare ? (
        <div className="row end">
          {choice === 'tailscale' && tsOn ? (
            <span className="chip ok">Remote access is on</span>
          ) : choice === 'tailscale' ? (
            // Nothing to turn on until Tailscale is there; the card above says what to install.
            ts?.installed && (
              <button
                type="button"
                className="btn pri"
                disabled={!ts.ready || !ts.httpsReady || starting}
                onClick={() => void enable('tailscale')}
                data-testid="remote-enable-ts"
              >
                {starting && status.provider === 'tailscale' ? 'Starting…' : 'Turn on Tailscale'}
              </button>
            )
          ) : choice === 'cloudflare' ? (
            <button type="button" className="btn pri" onClick={() => setCfView(true)}>
              Set up Cloudflare…
            </button>
          ) : null}
        </div>
      ) : (
        <div className="ft">
          {onSkip && (
            <button type="button" className="btn lg ghost" onClick={onSkip}>
              Back
            </button>
          )}
          {choice === 'tailscale' && tsOn ? (
            <button type="button" className="btn pri lg" onClick={onDone}>
              Continue
            </button>
          ) : choice === 'tailscale' ? (
            <button
              type="button"
              className="btn pri lg"
              disabled={!ts?.ready || !ts.httpsReady || starting}
              onClick={() => void enable('tailscale')}
              data-testid="remote-enable-ts"
            >
              {starting && status.provider === 'tailscale' ? 'Starting…' : 'Turn on'}
            </button>
          ) : choice === 'cloudflare' ? (
            <button type="button" className="btn pri lg" onClick={() => setCfView(true)}>
              Continue
            </button>
          ) : (
            <button type="button" className="btn pri lg" onClick={onSkip ?? onDone}>
              Continue
            </button>
          )}
        </div>
      )}
    </div>
  );
}
