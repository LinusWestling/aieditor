import os from 'node:os';
import path from 'node:path';
import { envVar } from '@aieditor/shared';

/** The user's home. `<APP>_HOME_OVERRIDE` redirects it for tests and QA so nothing touches the real home. */
export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  return env[envVar('HOME_OVERRIDE')] || os.homedir();
}

/** Claude's config folder: `$CLAUDE_CONFIG_DIR`, else `<home>/.claude` (moves with the env var, research/skills.md). */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.CLAUDE_CONFIG_DIR;
  return fromEnv ? path.resolve(fromEnv) : path.join(homeDir(env), '.claude');
}

/** Canonical skills folder of a scope root: `<root>/.agents/skills`. */
export const agentsSkillsDir = (root: string): string => path.join(root, '.agents', 'skills');
