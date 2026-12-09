import { type AgentBackendInfo, type BackendId, PROVIDERS, type ProviderId } from '@aieditor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../design/Icon.tsx';
import { useApp } from '../../state/app.tsx';
import { runInTerminal } from '../../tabs/agent/Failures.tsx';
import { useUsage } from '../usage/useUsage.ts';

/** What the person should do next for one backend. */
export type ConnectState = 'ok' | 'missing' | 'signed-out' | 'expired' | 'unknown' | 'no-cli-login';

/** What to run (or where to go) to get each backend. The ACP adapters are separate packages (research/acp-agents.md). */
export const INSTALL_BACKEND: Record<BackendId, string> = {
  'claude-native': 'npm install -g @anthropic-ai/claude-code',
  'claude-acp': 'npm install -g @agentclientprotocol/claude-agent-acp',
  'codex-acp': 'npm install -g @openai/codex @agentclientprotocol/codex-acp',
  'antigravity-acp': 'https://antigravity.google (download Antigravity CLI)',
  'gemini-cli-acp': 'npm install -g @google/gemini-cli',
  'kimi-acp': 'npm install -g @moonshot-ai/kimi-code',
};

/** The provider's usual install (the Agent picker shows it). */
export const INSTALL: Record<ProviderId, string> = {
  claude: INSTALL_BACKEND['claude-native'],
  codex: INSTALL_BACKEND['codex-acp'],
  gemini: INSTALL_BACKEND['gemini-cli-acp'],
  kimi: INSTALL_BACKEND['kimi-acp'],
};

/** Short backend names for the lists. */
export const BACKEND_NAME: Record<BackendId, string> = {
  'claude-native': 'Native · subscription',
  'claude-acp': 'ACP · API key',
  'codex-acp': 'Codex CLI',
  'antigravity-acp': 'Antigravity · Google account',
  'gemini-cli-acp': 'Gemini CLI · API key',
  'kimi-acp': 'Kimi CLI',
};

/** The CLI's own sign-in when the daemon does not report one (Claude Code 2.1.x: `claude auth login`). */
const LOGIN_FALLBACK: Partial<Record<BackendId, string[]>> = {
  'claude-native': ['claude', 'auth', 'login'],
};

export function loginCommandFor(info: AgentBackendInfo | undefined): string[] | undefined {
  return info?.loginCommand ?? (info ? LOGIN_FALLBACK[info.backend] : undefined);
}

export function connectState(info: AgentBackendInfo | undefined): ConnectState {
  if (!info) return 'unknown';
  if (!info.installed) return 'missing';
  const s = info.login.status;
  if (s === 'signed-in') return 'ok';
  if (s !== 'unknown' && !loginCommandFor(info)) return 'no-cli-login';
  return s === 'signed-out' ? 'signed-out' : s === 'expired' ? 'expired' : 'unknown';
}

const METHOD: Record<string, string> = {
  'api-key': 'API key',
  subscription: 'subscription',
  native: 'subscription',
  enterprise: 'enterprise',
};

/** One honest line: "not installed", "not signed in", "signed in · subscription · Max". */
export function statusText(info: AgentBackendInfo | undefined): string {
  switch (connectState(info)) {
    case 'missing':
      return 'not installed';
    case 'signed-out':
      return 'installed, not signed in';
    case 'expired':
      return 'installed, login expired';
    case 'no-cli-login':
      return 'installed, no API key found';
    case 'unknown':
      return info ? 'installed, sign-in not confirmed' : 'not checked';
    default: {
      const l = info?.login;
      return ['signed in', l?.method ? METHOD[l.method] : undefined, l?.plan].filter(Boolean).join(' · ');
    }
  }
}

/** Sign in / install / re-check actions. The CLI's own login runs in the terminal drawer; no token passes through us. */
export function useConnect(recheck: () => Promise<AgentBackendInfo[]>) {
  const { api, repo, toast } = useApp();
  const { refresh } = useUsage();
  const [checking, setChecking] = useState(false);
  const [waiting, setWaiting] = useState<BackendId | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => clearInterval(timer.current ?? undefined), []);
  const stop = useCallback(() => {
    clearInterval(timer.current ?? undefined);
    setWaiting(null);
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      const list = await recheck();
      void refresh().catch(() => {});
      return list;
    } catch (e) {
      toast((e as Error).message, 'error');
      return [];
    } finally {
      setChecking(false);
    }
  }, [recheck, refresh, toast]);

  const copy = useCallback(
    (text: string, what: string) =>
      navigator.clipboard?.writeText(text).then(
        () => toast(`${what} copied: ${text}`),
        () => toast(text),
      ) ?? toast(text),
    [toast],
  );

  const signIn = useCallback(
    (info: AgentBackendInfo) => {
      const cmd = loginCommandFor(info);
      if (!cmd) return;
      const label = PROVIDERS[info.provider].label;
      const ok = api.role === 'desktop' && runInTerminal(cmd, repo?.path ?? '', `${label} sign-in`);
      if (!ok) {
        copy(cmd.join(' '), 'Sign-in command');
        return;
      }
      setWaiting(info.backend);
      clearInterval(timer.current ?? undefined);
      let tries = 0;
      timer.current = setInterval(async () => {
        tries += 1;
        const list = await recheck().catch(() => []);
        void refresh().catch(() => {});
        if (list.find((a) => a.backend === info.backend)?.login.status === 'signed-in' || tries > 100) stop();
      }, 3000);
    },
    [api, repo, copy, recheck, refresh, stop],
  );

  return { checking, waiting, check, signIn, stopWaiting: stop, copy };
}

/** The buttons for one backend, by state. `compact` is for the profile menu. */
export function ConnectButtons({
  info,
  connect,
  compact,
  onSignIn,
}: {
  info: AgentBackendInfo | undefined;
  connect: ReturnType<typeof useConnect>;
  /** No per-row Re-check (the profile menu has one for every agent). */
  compact?: boolean;
  /** After the sign-in command was sent (the profile menu closes to show the terminal drawer). */
  onSignIn?: () => void;
}) {
  const { api } = useApp();
  const state = connectState(info);
  const waiting = !!info && connect.waiting === info.backend;
  return (
    <span className="row" style={{ gap: 4, flexShrink: 0 }}>
      {state === 'missing' && info && (
        <button
          type="button"
          className="btn sm"
          title={INSTALL_BACKEND[info.backend]}
          onClick={() => connect.copy(INSTALL_BACKEND[info.backend], 'Install command')}
        >
          <Icon name="copy" size="s" />
          Copy install command
        </button>
      )}
      {(state === 'signed-out' || state === 'expired' || state === 'unknown') &&
        info &&
        loginCommandFor(info) &&
        api.role === 'desktop' &&
        (waiting ? (
          <button type="button" className="btn sm" onClick={connect.stopWaiting} title="Stop waiting">
            <span className="dot run" />
            Waiting…
          </button>
        ) : (
          <button
            type="button"
            className="btn sm pri"
            title={loginCommandFor(info)?.join(' ')}
            onClick={() => {
              connect.signIn(info);
              onSignIn?.();
            }}
          >
            Sign in
          </button>
        ))}
      {!compact && (
        <button
          type="button"
          className="btn sm ghost"
          disabled={connect.checking}
          title="Check this agent again"
          aria-label="Re-check"
          onClick={() => void connect.check()}
        >
          <Icon name="refresh" size="s" />
          Re-check
        </button>
      )}
    </span>
  );
}
