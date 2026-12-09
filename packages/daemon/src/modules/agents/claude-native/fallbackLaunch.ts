import type { LaunchSpec } from '../backend.ts';

/**
 * Stand-in for W0's `resolveLaunch('claude-native')` (agents/launch.ts) until it lands on main:
 * the real `claude` from PATH. Mock mode (fake TUI) only exists once W0's drop 2 is merged.
 */
export function fallbackClaudeLaunch(): LaunchSpec {
  return { command: process.platform === 'win32' ? 'claude.cmd' : 'claude', args: [], mock: false };
}
