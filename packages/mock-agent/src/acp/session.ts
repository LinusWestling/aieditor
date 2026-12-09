/** Mock session records, persisted so session/load, list and resume work across agent restarts. */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { APP_NAME } from '@aieditor/shared';
import type { Persona } from '../personas.ts';
import { initialUsage, type UsageState } from './usage.ts';

export interface McpServerSpec {
  name: string;
  command?: string;
  args?: string[];
  env?: { name: string; value: string }[];
  type?: 'http' | 'sse' | 'stdio';
  url?: string;
  headers?: { name: string; value: string }[];
}

export interface SessionRecord {
  id: string;
  cwd: string;
  title: string | null;
  updatedAt: string;
  modeId: string;
  model: string;
  turn: number;
  /** session/update payloads in order, replayed by session/load. */
  history: Record<string, unknown>[];
  usage: UsageState;
  /** Remembered allow_always / reject_always answers, by action key. */
  remembered: Record<string, 'allow' | 'reject'>;
  mcpServers: McpServerSpec[];
  /** An auth failure already fired in this session (`fail.once` steps fire only the first time). */
  authFailed?: boolean;
  /** Live children (sub-agents) of this session; not persisted. */
  children?: Set<string>;
  parentId?: string;
}

const MAX_HISTORY = 4000;

export function stateDir(p: Persona, env = process.env): string {
  const base = env.MOCK_STATE_DIR || path.join(os.tmpdir(), `${APP_NAME}-mock-agent`);
  const dir = path.join(base, p.backend);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function newRecord(p: Persona, id: string, cwd: string, modeId: string): SessionRecord {
  return {
    id,
    cwd,
    title: null,
    updatedAt: new Date().toISOString(),
    modeId,
    model: p.models[0]?.value ?? 'mock',
    turn: 0,
    history: [],
    usage: initialUsage(),
    remembered: {},
    mcpServers: [],
  };
}

export function saveRecord(dir: string, r: SessionRecord): void {
  if (r.parentId) return; // children live only inside their parent
  if (r.history.length > MAX_HISTORY) r.history.splice(0, r.history.length - MAX_HISTORY);
  const { children: _c, ...data } = r;
  writeFileSync(path.join(dir, `${r.id}.json`), JSON.stringify(data));
}

export function loadRecord(dir: string, id: string): SessionRecord | null {
  if (!/^[\w-]+$/.test(id)) return null;
  const f = path.join(dir, `${id}.json`);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, 'utf8')) as SessionRecord;
}

export function listRecords(dir: string, cwd?: string): SessionRecord[] {
  const out: SessionRecord[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const r = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as SessionRecord;
      if (!cwd || r.cwd === cwd) out.push(r);
    } catch {
      /* skip a broken file */
    }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
