import { envVar } from '@aieditor/shared';
import type { SettingsStore } from '../../settings/store.ts';
import type { LaunchSpec } from '../backend.ts';
import { ACP_PROFILES, type AcpProfile } from './profiles.ts';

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
  // Dev/QA only, until W0's mock personas land: <PREFIX>_FIXTURE_AGENT=<path to test/fixtures/acp-agent.mjs>
  // runs every ACP backend as the W2 fixture agent (marked mock), advertising that backend's native
  // modes. <PREFIX>_FIXTURE_SIGNED_OUT=<backend,...> starts those signed out.
  const fixture = process.env[envVar('FIXTURE_AGENT')];
  const signedOut = new Set((process.env[envVar('FIXTURE_SIGNED_OUT')] ?? '').split(','));
  return (backend: AcpProfile['backend']): LaunchSpec => {
    if (fixture) {
      const natives = ACP_PROFILES[backend].modes.map((x) => x.native).filter((x): x is string => !!x);
      return {
        command: process.execPath,
        args: [fixture],
        env: {
          FIXTURE_MODES: natives.join(','),
          FIXTURE_ASK_FREE: natives.at(-1) ?? '',
          FIXTURE_EDIT_ASK: ACP_PROFILES[backend].modes.find((x) => x.mode === 'ask')?.native ?? '',
          ...(signedOut.has(backend) ? { FIXTURE_SIGNED_OUT: '1' } : {}),
        },
        mock: true,
      };
    }
    const override = settings.get().backends[backend]?.command;
    const real = REAL[backend];
    return { command: override || real.command, args: real.args, mock: false };
  };
}
