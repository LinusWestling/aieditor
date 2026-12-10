/** The workspace-trust list ("Do you trust the files in this folder?"), kept in the mock state dir. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_NAME } from '@aieditor/shared';

function trustFile(env: NodeJS.ProcessEnv): string {
  const dir = env.MOCK_STATE_DIR || path.join(os.tmpdir(), `${APP_NAME}-mock-agent`);
  return path.join(dir, 'claude-tui-trust.json');
}

export function isTrusted(env: NodeJS.ProcessEnv, cwd: string): boolean {
  if (env.MOCK_TRUST === '1') return true;
  try {
    return (JSON.parse(readFileSync(trustFile(env), 'utf8')) as string[]).includes(cwd);
  } catch {
    return false;
  }
}

export function trust(env: NodeJS.ProcessEnv, cwd: string): void {
  const f = trustFile(env);
  let list: string[] = [];
  try {
    list = JSON.parse(readFileSync(f, 'utf8')) as string[];
  } catch {
    list = [];
  }
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify([...new Set([...list, cwd])]));
}
