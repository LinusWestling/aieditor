import type { SettingsStore } from '../../settings/store.ts';
import type { LaunchSpec } from '../backend.ts';
import type { AcpProfile } from './profiles.ts';

/**
 * Real-CLI launch lines from research/acp-agents.md. Used only until W0's `resolveLaunch`
 * (agents/launch.ts) is on main; W2 then switches to it and deletes this file.
 */
const REAL: Record<AcpProfile['backend'], { command: string; args: string[] }> = {
  // --hide-claude-auth: no claude.ai subscription login offered through our app (D22).
  'claude-acp': { command: 'claude-agent-acp', args: ['--hide-claude-auth'] },
  'codex-acp': { command: 'codex-acp', args: [] },
  'gemini-cli-acp': { command: 'gemini', args: ['--acp'] },
  'antigravity-acp': { command: 'agy', args: ['acp'] },
  'kimi-acp': { command: 'kimi', args: ['acp'] },
};

export function fallbackLaunch(settings: SettingsStore) {
  return (backend: AcpProfile['backend']): LaunchSpec => {
    const override = settings.get().backends[backend]?.command;
    const real = REAL[backend];
    return { command: override || real.command, args: real.args, mock: false };
  };
}
