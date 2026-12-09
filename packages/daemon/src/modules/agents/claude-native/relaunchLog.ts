import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';

/** One CLI relaunch: what changed, who asked, and which sub-agents were running at the time. */
export interface RelaunchEntry {
  time: string;
  sessionId: string;
  reason: string;
  value: string;
  /** `{ method: 'session.setEffort', role: 'desktop' }`, or `internal` when a queued change applied itself. */
  trigger: { method: string; role: string } | 'internal';
  /** Sub-agents still running when the CLI was killed (empty when it waited for them). */
  children: { id: string; title: string }[];
  /** Waited for sub-agents / the turn before restarting. */
  deferred: boolean;
  /** `force: true`: restarted although sub-agents were running. */
  forced: boolean;
}

export const RELAUNCH_LOG_MAX = 1_000_000;

/** `<dataDir>/logs/relaunch.log`, JSON lines; past ~1 MB the old file becomes `relaunch.log.1`. Never throws. */
export function logRelaunch(dataDir: string | undefined, entry: RelaunchEntry): void {
  if (!dataDir) return;
  try {
    const dir = path.join(dataDir, 'logs');
    const file = path.join(dir, 'relaunch.log');
    mkdirSync(dir, { recursive: true });
    try {
      if (statSync(file).size > RELAUNCH_LOG_MAX) renameSync(file, `${file}.1`);
    } catch {
      // no file yet
    }
    appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch {
    // a log must never break a session
  }
}
