import {
  type AgentBackendInfo,
  APP_NAME,
  type DiscoveredRepo,
  PROVIDERS,
  type ProviderId,
} from '@aieditor/shared';
import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client.ts';
import { Avatar, Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { desktop } from '../../state/desktop.ts';
import { useRemoteStatus } from '../remote/useRemote.ts';
import { useAgents } from '../settings/useAgents.ts';

type StepProps = { onBack: () => void; onNext: () => void; onSkip: () => void };

import { ConnectButtons, useConnect } from '../agents/AgentConnect.tsx';
import { RemoteOnboardingPair, RemoteOnboardingRemote } from '../settings/remoteSlot.tsx';

const STEPS = ['Repository', 'Agents', 'Remote access', 'Phone'] as const;

function Frame({
  step,
  title,
  sub,
  children,
  footer,
}: {
  step: number;
  title: string;
  sub: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="win app" data-testid={`onboarding-${STEPS[step]?.toLowerCase().split(' ')[0]}`}>
      <div className="top" style={{ gridTemplateColumns: '1fr auto 1fr' }}>
        <div className="l">
          <span className="t3 sm">Welcome to {APP_NAME}</span>
        </div>
        <span />
        <div className="r" />
      </div>
      <div className="ob">
        <div className="steps2">
          {STEPS.map((s, i) => (
            <span key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
              <i>{i < step ? '✓' : i + 1}</i>
              {s}
            </span>
          ))}
        </div>
        <div className="panel obcard">
          <div>
            <div className="xxl">{title}</div>
            <div className="t2" style={{ marginTop: 4 }}>
              {sub}
            </div>
          </div>
          <div className="stack" style={{ gap: 'var(--s3)', flex: 1, minHeight: 0, overflow: 'auto' }}>
            {children}
          </div>
          <div className="ft">{footer}</div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- ob-repo ---------------- */
function RepoStep({ onNext }: { onNext: () => void }) {
  const { api, setRepo } = useApp();
  const [found, setFound] = useState<DiscoveredRepo[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [needsInit, setNeedsInit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.call('repo.discover', {}).then(setFound, () => setFound([]));
  }, [api]);

  const path = picked ?? (typed.trim() || null);
  const choose = async () => {
    if (desktop) {
      const p = await desktop.pickFolder();
      if (p) {
        setPicked(p);
        setNeedsInit(false);
        setError(null);
      }
    }
  };
  const open = async (init = false) => {
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      const info = await api.call(init ? 'repo.init' : 'repo.open', { path });
      setRepo(info);
      onNext();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'not_found' && /not a git repository/i.test(e.message))
        setNeedsInit(true);
      else setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <Frame
      step={0}
      title="Open a repository"
      sub={`${APP_NAME} works on folders already on this computer.`}
      footer={
        <>
          {!path && (
            <span className="t3 sm" data-testid="ob-need-folder">
              Choose a folder first
            </span>
          )}
          <button
            type="button"
            className="btn pri lg"
            disabled={!path || busy}
            onClick={() => open(needsInit)}
            data-testid="ob-continue"
          >
            {needsInit ? 'Run git init and continue' : 'Continue'}
          </button>
        </>
      }
    >
      <button
        type="button"
        className={`opt${picked && !found.some((f) => f.path === picked) ? ' on' : ''}`}
        style={{ textAlign: 'left', width: '100%' }}
        onClick={choose}
        disabled={!desktop}
        data-testid="ob-choose"
      >
        <span className={`radio${picked && !found.some((f) => f.path === picked) ? ' on' : ''}`} />
        <div className="grow">
          <b>Choose a folder…</b>
          <div className="t3 sm">
            {picked && !found.some((f) => f.path === picked) ? picked : 'Any local Git repository'}
          </div>
        </div>
        <Icon name="folder" />
      </button>
      {!desktop && (
        <label className="in">
          <Icon name="folder" size="s" />
          <input
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setPicked(null);
              setNeedsInit(false);
            }}
            placeholder="/path/to/repository"
            aria-label="Repository path"
            data-testid="ob-path"
          />
        </label>
      )}
      {found.length > 0 && (
        <div className="cap" style={{ marginTop: 'var(--s2)' }}>
          Found nearby
        </div>
      )}
      {found.map((r) => (
        <button
          type="button"
          key={r.path}
          className={`opt${picked === r.path ? ' on' : ''}`}
          style={{ alignItems: 'center', textAlign: 'left', width: '100%' }}
          onClick={() => {
            setPicked(r.path);
            setNeedsInit(false);
            setError(null);
          }}
          data-testid="ob-found"
        >
          <span className={`radio${picked === r.path ? ' on' : ''}`} />
          <div className="grow">
            <b>{r.name}</b>
            <div className="t3 mono xs">{r.path}</div>
          </div>
          <span className="chip mono">
            <Icon name="branch" size="s" />
            {r.branch ?? 'repo'}
            {r.dirty ? ` · ${r.dirty} changed` : ' · clean'}
          </span>
        </button>
      ))}
      {needsInit && (
        <div className="note-k" data-testid="ob-init">
          <Icon name="warn" size="s" />
          <span>
            <b>{path}</b> isn’t a Git repository yet. {APP_NAME} can run{' '}
            <span className="mono">git init</span> there. Nothing is created until you press the button.
          </span>
        </div>
      )}
      {error && (
        <div className="note-k" style={{ background: 'var(--bad-soft)', borderColor: 'var(--bad-line)' }}>
          {error}
        </div>
      )}
      <div className="t3 sm">
        Folder isn’t a repository yet? {APP_NAME} offers <span className="mono">git init</span> after asking.
      </div>
    </Frame>
  );
}

/* ---------------- ob-agents ---------------- */
const BACKEND_NAME: Record<string, string> = {
  'claude-native': 'Native · subscription',
  'claude-acp': 'ACP · API key',
  'codex-acp': 'ACP adapter',
  'antigravity-acp': 'Antigravity · Google account',
  'gemini-cli-acp': 'Gemini CLI · API key / enterprise',
  'kimi-acp': 'ACP',
};

function loginText(a: AgentBackendInfo): string {
  const l = a.login;
  if (l.status === 'signed-in')
    return `${l.plan ? `${l.plan} · ` : ''}signed in, as reported by ${PROVIDERS[a.provider].label}`;
  if (l.status === 'expired') return 'login expired';
  if (l.status === 'signed-out') return 'not signed in';
  return 'sign-in status unknown';
}

function AgentsStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const { agents, pending, recheck } = useAgents();
  const connect = useConnect(recheck);
  const providers = Object.keys(PROVIDERS) as ProviderId[];
  const ready = (p: ProviderId) =>
    agents?.some((a) => a.provider === p && a.installed && a.login.status === 'signed-in');
  const count = providers.filter(ready).length;
  return (
    <Frame
      step={1}
      title="Your coding agents"
      sub="Found on your PATH. Use any one, or all four."
      footer={
        <>
          <button type="button" className="btn lg ghost" onClick={onBack}>
            Back
          </button>
          <button type="button" className="btn pri lg" onClick={onNext} data-testid="ob-continue">
            {count > 0 ? `Continue with ${count} agent${count === 1 ? '' : 's'}` : 'Continue'}
          </button>
        </>
      }
    >
      {agents === undefined && !pending && (
        <div className="note-k">
          <Icon name="warn" size="s" />
          Agent detection is not available in this build yet. You can still continue; each CLI keeps its own
          login.
        </div>
      )}
      {providers.map((p) => {
        const list = agents?.filter((a) => a.provider === p) ?? [];
        const found = list.filter((a) => a.installed);
        return (
          <div className="card pad stack" style={{ gap: 'var(--s2)' }} key={p} data-testid={`ob-agent-${p}`}>
            <div className="row">
              <Avatar provider={p} size="l" />
              <div className="grow">
                <b>{PROVIDERS[p].label}</b>{' '}
                <span className="t3 mono xs">{found[0]?.version ?? (agents ? 'not found' : '')}</span>
                <div className="t2 xs">
                  {found.length
                    ? found.map((a) => `${BACKEND_NAME[a.backend]}: ${loginText(a)}`).join(' · ')
                    : agents
                      ? 'Not found on your PATH. Install it, then re-check.'
                      : 'Detection unavailable'}
                </div>
              </div>
              {ready(p) ? (
                <span className="chip ac">
                  <Icon name="check" size="s" />
                  ready
                </span>
              ) : (
                <ConnectButtons
                  info={found.find((a) => a.login.status !== 'signed-in') ?? list[0]}
                  connect={connect}
                />
              )}
            </div>
          </div>
        );
      })}
      <div className="t3 sm">
        Detection only. Each CLI keeps its own login and config; {APP_NAME} never handles subscription tokens.
      </div>
    </Frame>
  );
}

/* ---------------- ob-remote, ob-pair (W5's RemoteOnboardingRemote and RemoteOnboardingPair) ---------------- */
function RemoteStep({ kind, onBack, onNext, onSkip }: StepProps & { kind: 'remote' | 'pair' }) {
  const remote = useRemoteStatus();
  const on = remote.state === 'on';
  const Body = kind === 'remote' ? RemoteOnboardingRemote : RemoteOnboardingPair;
  return (
    <Frame
      step={kind === 'remote' ? 2 : 3}
      title={kind === 'remote' ? 'Reach it from your phone' : 'Pair your phone'}
      sub={
        kind === 'remote'
          ? `Optional. Works only while ${APP_NAME} is open on this computer.`
          : 'Scan the code with your phone, then add the app to your home screen.'
      }
      footer={
        <>
          <button type="button" className="btn lg ghost" onClick={onBack}>
            Back
          </button>
          {/* Enabling remote access is optional, so Continue always advances. */}
          {kind === 'remote' ? (
            // Pairing a phone needs remote access, so without it this is the last step.
            <button
              type="button"
              className="btn pri lg"
              onClick={on ? onNext : onSkip}
              data-testid="ob-continue"
            >
              {on ? 'Continue' : 'Finish'}
            </button>
          ) : (
            <button type="button" className="btn pri lg" onClick={onSkip} data-testid="ob-finish">
              Finish
            </button>
          )}
        </>
      }
    >
      {kind === 'pair' && !on ? (
        <div className="note-k" data-testid="ob-pair-needs-remote">
          <Icon name="warn" size="s" />
          Turn on remote access first. A phone can only reach this computer through Tailscale or Cloudflare.
        </div>
      ) : Body ? (
        <Body onBack={onBack} onNext={onNext} onSkip={onSkip} />
      ) : (
        <div className="note-k">
          <Icon name="warn" size="s" />
          Remote access is set up by its own module, which is not part of this build. You can skip this step.
        </div>
      )}
    </Frame>
  );
}

/**
 * First run (ob-*): shown on the desktop until `settings.onboarded` is true. Never shown on a paired phone.
 * `again`: opened from Settings → Agents → Run onboarding again; starts at the agents step and can be closed.
 */
export function Onboarding({ onDone, again }: { onDone: () => void; again?: boolean }) {
  const [step, setStep] = useState(again ? 1 : 0);
  const body =
    step === 0 ? (
      <RepoStep onNext={() => setStep(1)} />
    ) : step === 1 ? (
      <AgentsStep onBack={() => setStep(0)} onNext={() => setStep(2)} />
    ) : step === 2 ? (
      <RemoteStep kind="remote" onBack={() => setStep(1)} onNext={() => setStep(3)} onSkip={onDone} />
    ) : (
      <RemoteStep kind="pair" onBack={() => setStep(2)} onNext={onDone} onSkip={onDone} />
    );
  if (!again) return body;
  return (
    <>
      {body}
      <button
        type="button"
        className="btn sm ghost"
        style={{ position: 'fixed', top: 10, right: 14, zIndex: 50 }}
        onClick={onDone}
        data-testid="ob-close"
      >
        <Icon name="x" size="s" />
        Close
      </button>
    </>
  );
}
