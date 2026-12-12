import xterm from '@xterm/headless';
import type { ResolvedLaunch } from '../agents/launch.ts';
import { type Pty, ptyEnv, spawnPty } from '../terminal/index.ts';
import type { UsageReport } from './report.ts';

const MINUTE = 60_000;
const WINDOWS = [
  { heading: '5-hour', id: 'session', label: '5-hour', maxMinutes: 5 * 60 },
  { heading: 'Weekly', id: 'weekly', label: '7-day', maxMinutes: 7 * 24 * 60 },
  { heading: 'Monthly', id: 'monthly', label: 'monthly' },
] as const;

/** The TUI rounds the remaining duration down. Use its upper bound so a limit does not lift early. */
function resetTime(detail: string, now: number, maxMinutes?: number): string | undefined {
  const duration = /^resets in (?:(<1m)|(\d{1,2})d (\d{1,2})h|(?:(\d{1,2})h )?(\d{1,2})m)$/.exec(detail);
  if (!duration) return undefined;
  const [, soon, days, dayHours, hours, minutes] = duration;
  const roundedUp = soon
    ? 1
    : days
      ? Number(days) * 1440 + Number(dayHours) * 60 + 60
      : Number(hours ?? 0) * 60 + Number(minutes) + 1;
  return new Date(now + Math.min(roundedUp, maxMinutes ?? Infinity) * MINUTE).toISOString();
}

/**
 * MiniMax's interactive /usage renders the account's remaining percent and a reset countdown.
 * The current CLI always renders Weekly for a Token Plan, including plans without a 5-hour cap.
 * Wait for that row (or Monthly) to avoid publishing a partial repaint.
 */
export function readMiniMaxQuota(screen: string, now: number): UsageReport | null {
  if (!/^\s*(?:[│|]\s*)?Account\s*[│|]?\s*$/m.test(screen)) return null;
  if (
    /^\s*(?:[│|]\s*)?(?:Quota\s*:?\s+No Token Plan subscription|Plan\s*:?\s+Run \/login to view plan and quota)\s*[│|]?\s*$/m.test(
      screen,
    )
  )
    return { source: 'cli-command', windows: [] };
  const windows: NonNullable<UsageReport['windows']> = [];
  let complete = false;
  for (const { heading, id, label, ...window } of WINDOWS) {
    const row = new RegExp(`^\\s*(?:[│|]\\s*)?${heading}[:]?[ \\t]+(.*?)\\s*[│|]?\\s*$`, 'm').exec(
      screen,
    )?.[1];
    const quota = row && /(?:^|\s)(?:(\d{1,3})% left|(Unlimited|—))(?: · (.+))?$/.exec(row);
    if (!quota) continue;
    if (id !== 'session') complete = true;
    if (quota[2] === 'Unlimited') continue;
    const remaining = quota[1] === undefined ? null : Number(quota[1]);
    if (remaining !== null && remaining > 100) return null;
    const resetsAt = resetTime(quota[3] ?? '', now, 'maxMinutes' in window ? window.maxMinutes : undefined);
    windows.push({
      id,
      label,
      usedPct: remaining === null ? null : 100 - remaining,
      ...(resetsAt ? { resetsAt } : {}),
    });
  }
  return complete ? { source: 'cli-command', windows } : null;
}

/** Render the CLI's actual screen. A refresh owns its PTY until exit, including on abort or timeout. */
export async function readMiniMaxAccount(
  launch: ResolvedLaunch,
  { cwd, signal, timeoutMs }: { cwd: string; signal: AbortSignal; timeoutMs: number },
): Promise<UsageReport | null> {
  if (signal.aborted) return null;
  const cols = 132;
  const rows = 36;
  const term = new xterm.Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 });
  let child: Pty;
  try {
    child = spawnPty({ ...launch, cwd, cols, rows, env: { ...ptyEnv(launch.env ?? {}), NO_COLOR: '1' } });
  } catch {
    term.dispose();
    return null;
  }
  return new Promise((resolve) => {
    let result: UsageReport | null = null;
    let stopping = false;
    let killTimer: NodeJS.Timeout | undefined;
    const stop = (report: UsageReport | null) => {
      if (stopping) return;
      stopping = true;
      result = report;
      clearTimeout(timer);
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000).unref();
      child.kill('SIGTERM');
    };
    const abort = () => stop(null);
    const timer = setTimeout(abort, timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    child.onExit(() => {
      stopping = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal.removeEventListener('abort', abort);
      term.dispose();
      resolve(signal.aborted ? null : result);
    });
    term.onData((data) => {
      if (!stopping) child.write(data);
    });
    child.onData((data) => {
      if (stopping) return;
      term.write(data, () => {
        if (stopping) return;
        const buffer = term.buffer.active;
        const screen = Array.from(
          { length: rows },
          (_, i) => buffer.getLine(buffer.viewportY + i)?.translateToString(true) ?? '',
        ).join('\n');
        const report = readMiniMaxQuota(screen, Date.now());
        if (report) stop(report);
      });
    });
  });
}
