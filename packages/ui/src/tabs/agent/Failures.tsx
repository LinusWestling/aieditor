import { type AgentBackendInfo, PROVIDERS, type SessionSummary } from '@aieditor/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Agent process crashed (ag-crash): last output verbatim, edits kept, resume. */
export function CrashCard({
  s,
  text,
  at,
  changedFiles,
  active,
}: {
  s: SessionSummary;
  text: string;
  at: string;
  changedFiles: number;
  active: boolean;
}) {
  const { api, toast } = useApp();
  const [head, ...rest] = text.split('\n');
  const exit = /exit (\d+)/.exec(head ?? '')?.[1];
  const stderr = rest.join('\n').trim();
  const label = PROVIDERS[s.provider].label;
  const [busy, setBusy] = useState(false);
  return (
    <div className="tc bad" data-testid="crash-card">
      <div className="h">
        <span className="dot err" />
        <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
          {label} stopped unexpectedly
        </span>
        <span className="sp" />
        <span className="meta">
          {exit ? `exit ${exit} · ` : ''}
          {time(at)}
        </span>
      </div>
      {stderr && (
        <div className="out ag-wrap">
          <i>{s.backend} stderr (last lines)</i>
          {'\n'}
          <em>{stderr}</em>
        </div>
      )}
      {active && (
        <div className="bd stack" style={{ gap: 'var(--s3)' }}>
          <div className="t2 sm">
            {changedFiles > 0
              ? `Its ${changedFiles} file change${changedFiles === 1 ? ' is' : 's are'} kept. `
              : ''}
            Resuming reloads the conversation where {label} supports it.
          </div>
          <div className="acts">
            <button
              type="button"
              className="btn pri"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                api
                  .call('session.retry', { sessionId: s.id })
                  .catch((e: Error) => toast(e.message, 'error'))
                  .finally(() => setBusy(false));
              }}
            >
              <Icon name="refresh" size="s" />
              Resume session
            </button>
            {stderr && (
              <button
                type="button"
                className="btn ghost"
                onClick={() => navigator.clipboard?.writeText(stderr)}
              >
                <Icon name="copy" size="s" />
                Copy output
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Ask the terminal drawer (W3) to run a CLI's own login. The drawer sets `accepted` when it takes it;
 * without a drawer the card falls back to showing the command.
 */
export function runInTerminal(command: string[], cwd: string, title: string): boolean {
  const detail = { command, cwd, title, accepted: false };
  window.dispatchEvent(new CustomEvent('app:terminal-run', { detail }));
  return detail.accepted;
}

/**
 * Login expired (ag-login) → CLI sign-in flow (ag-login-term). The app never handles tokens:
 * the CLI's own login runs in the terminal drawer; we watch agents.list until it reports signed in,
 * then session.retry sends the queued message.
 */
export function LoginCard({
  s,
  text,
  info,
  reloadAgents,
  active,
}: {
  s: SessionSummary;
  text: string;
  info: AgentBackendInfo | undefined;
  reloadAgents: (refresh: boolean) => Promise<AgentBackendInfo[]>;
  active: boolean;
}) {
  const { api, toast } = useApp();
  const label = PROVIDERS[s.provider].label;
  // waiting: the CLI's sign-in runs in the drawer; manual: no drawer, copy the command; sending: signed in, retrying.
  const [phase, setPhase] = useState<'idle' | 'waiting' | 'manual' | 'sending'>('idle');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cmd = info?.loginCommand;
  useEffect(() => () => clearInterval(timer.current ?? undefined), []);
  useEffect(() => {
    if (!active) {
      clearInterval(timer.current ?? undefined);
      setPhase('idle');
    }
  }, [active]);

  const watch = () => {
    clearInterval(timer.current ?? undefined);
    timer.current = setInterval(async () => {
      const all = await reloadAgents(true).catch(() => []);
      const me = all.find((a) => a.backend === s.backend);
      if (me?.login.status === 'signed-in') {
        clearInterval(timer.current ?? undefined);
        setPhase('sending');
        api.call('session.retry', { sessionId: s.id }).catch((e: Error) => {
          toast(e.message, 'error');
          setPhase('idle');
        });
      }
    }, 3000);
  };
  const signIn = () => {
    if (!cmd) return;
    const ok = runInTerminal(cmd, s.worktreePath, `${label} sign-in`);
    setPhase(ok ? 'waiting' : 'manual');
    watch();
  };

  if (active && phase !== 'idle') {
    return (
      <div className="tc warn" data-testid="login-wait">
        <div className="h">
          <span className="dot run" />
          <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
            {phase === 'sending'
              ? `Signed in. Sending your message to ${label}…`
              : `Waiting for ${label} to report signed in…`}
          </span>
          <span className="sp" />
          {phase !== 'sending' && (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                clearInterval(timer.current ?? undefined);
                setPhase('idle');
              }}
            >
              Cancel
            </button>
          )}
        </div>
        {phase === 'manual' && cmd && (
          <>
            <div className="cmd">{cmd.join(' ')}</div>
            <div className="bd acts">
              <span className="t2 sm">
                Run {label}’s own sign-in in a terminal. Your queued message is sent after.
              </span>
              <span className="sp" />
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => navigator.clipboard?.writeText(cmd.join(' '))}
              >
                <Icon name="copy" size="s" />
                Copy
              </button>
            </div>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="tc warn" data-testid="login-card">
      <div className="h">
        <Icon name="lock" size="s" />
        <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
          {label} needs you to sign in again
        </span>
        <span className="sp" />
        <span className="meta">from {s.backend.replace(/-acp$/, '')}</span>
      </div>
      <div className="out ag-wrap">
        <u>{text}</u>
      </div>
      {active && (
        <div className="bd stack" style={{ gap: 'var(--s3)' }}>
          <div className="t2 sm">
            {cmd
              ? `Sign in with ${label} itself. When it reports signed in, your queued message is sent.`
              : `${label} over ACP uses an API key (ANTHROPIC_API_KEY). Set it, then resume.`}
          </div>
          <div className="acts">
            {cmd ? (
              <button type="button" className="btn pri" onClick={signIn} data-testid="sign-in">
                <Icon name="term" size="s" />
                Sign in in terminal
              </button>
            ) : (
              <button
                type="button"
                className="btn pri"
                onClick={() =>
                  api
                    .call('session.retry', { sessionId: s.id })
                    .catch((e: Error) => toast(e.message, 'error'))
                }
              >
                <Icon name="refresh" size="s" />
                Resume
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Rate limited, retrying (ag-rate): counts down to the retry; Retry now / Stop session. */
export function RateCard({ s, text, active }: { s: SessionSummary; text: string; active: boolean }) {
  const { api, toast } = useApp();
  const [msg, ...rest] = text.split('\n');
  const info = rest.join(' ');
  const at = /retrying at (\S+)/.exec(info)?.[1];
  const attempt = /attempt (\d+ of \d+)/.exec(info)?.[1];
  // The CLI retries on its own schedule; only Stop makes sense then.
  const cliRetries = /cli retries/.test(info);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  const left = at ? Math.max(0, Math.ceil((Date.parse(at) - now) / 1000)) : 0;
  const label = PROVIDERS[s.provider].label;
  return (
    <div className="tc warn" data-testid="rate-card">
      <div className="h">
        <Icon name="history" size="s" />
        <span className="ttl" style={{ fontFamily: 'var(--font)', fontWeight: 600 }}>
          Rate limited by the {label} API
        </span>
        <span className="sp" />
        {attempt && <span className="meta">attempt {attempt}</span>}
      </div>
      <div className="out ag-wrap">
        <u>{msg}</u>
        {active && (
          <>
            {'\n'}
            <i>{left > 0 ? `retrying in ${left} s` : 'retrying…'}</i>
          </>
        )}
      </div>
      {active && (
        <div className="bd acts">
          {cliRetries ? (
            <span className="t2 sm">{label} retries on its own.</span>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() =>
                api.call('session.retry', { sessionId: s.id }).catch((e: Error) => toast(e.message, 'error'))
              }
            >
              Retry now
            </button>
          )}
          <button
            type="button"
            className="btn ghost"
            onClick={() =>
              api.call('session.cancel', { sessionId: s.id }).catch((e: Error) => toast(e.message, 'error'))
            }
          >
            Stop session
          </button>
        </div>
      )}
    </div>
  );
}
