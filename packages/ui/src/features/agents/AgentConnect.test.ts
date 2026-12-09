import type { AgentBackendInfo } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { connectState, loginCommandFor, statusText } from './AgentConnect.tsx';

const base = {
  provider: 'claude',
  backend: 'claude-native',
  installed: true,
  modes: [],
  capabilities: { nestedSubagents: false, resume: false, list: false, fork: false, hub: false },
  login: { status: 'signed-out', method: null },
} as AgentBackendInfo;

describe('agent connection state', () => {
  it('not installed offers install', () => {
    const i = { ...base, installed: false };
    expect(connectState(i)).toBe('missing');
    expect(statusText(i)).toBe('not installed');
  });

  it('signed out Claude native signs in with `claude auth login` when the daemon reports no command', () => {
    expect(connectState(base)).toBe('signed-out');
    expect(statusText(base)).toBe('installed, not signed in');
    expect(loginCommandFor(base)).toEqual(['claude', 'auth', 'login']);
  });

  it('the daemon-reported command wins', () => {
    expect(loginCommandFor({ ...base, loginCommand: ['claude', 'setup-token'] })).toEqual([
      'claude',
      'setup-token',
    ]);
  });

  it('API-key-only backend with no key has no sign-in button', () => {
    const i = { ...base, backend: 'claude-acp' } as AgentBackendInfo;
    expect(connectState(i)).toBe('no-cli-login');
  });

  it('signed in shows method and plan', () => {
    const i = { ...base, login: { status: 'signed-in', method: 'native', plan: 'Max' } } as AgentBackendInfo;
    expect(connectState(i)).toBe('ok');
    expect(statusText(i)).toBe('signed in · subscription · Max');
  });
});
