import type { ChatItem } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import {
  cacheInfo,
  deriveActivity,
  fmtCache,
  fmtDuration,
  fmtIn,
  fmtResetLong,
  lastTurnMs,
  meterTone,
  planProgress,
  rereadWarning,
  windowShort,
  withChildren,
} from './statusbar.ts';

const T0 = Date.parse('2026-12-09T10:00:00Z');
const user = (at: string): ChatItem => ({ kind: 'user', id: `u${at}`, at, text: 'go', source: 'desktop' });
const tool = (
  title: string,
  status: 'running' | 'completed',
  kind = 'execute',
  at = '2026-12-09T10:00:05Z',
): ChatItem => ({
  kind: 'tool',
  id: `t${title}`,
  at,
  toolCall: { id: title, sessionId: 's', kind: kind as 'execute', title, status, startedAt: at },
});
const plan = (...e: [string, 'pending' | 'in_progress' | 'completed', string?][]): ChatItem => ({
  kind: 'plan',
  id: 'p',
  at: '2026-12-09T10:00:01Z',
  entries: e.map(([content, status, activeForm]) => ({
    content,
    status,
    ...(activeForm ? { activeForm } : {}),
  })),
});

describe('meter colouring', () => {
  it('is grey below 75, amber from 75, red from 90', () => {
    expect(meterTone(74.4)).toBe('ok');
    expect(meterTone(75)).toBe('warn');
    expect(meterTone(89)).toBe('warn');
    expect(meterTone(90)).toBe('bad');
    expect(meterTone(100)).toBe('bad');
    expect(meterTone(null)).toBe('ok');
  });
  it('warns at the configured provider threshold and marks a full limit red', () => {
    expect(meterTone(84, 80, 100)).toBe('warn');
    expect(meterTone(84, 90, 100)).toBe('ok');
    expect(meterTone(100, 100, 100)).toBe('bad');
  });
  it('shortens window labels', () => {
    expect(windowShort({ id: 'session', label: '5-hour' })).toBe('5h');
    expect(windowShort({ id: 'weekly', label: '7-day' })).toBe('7d');
    expect(windowShort({ id: 'x', label: 'Spend limit (month)' })).toBe('spen');
  });
});

describe('cache countdown', () => {
  it('uses the CLI expiry when reported', () => {
    const c = cacheInfo(
      {
        cache: 'warm',
        cacheExpiresAt: new Date(T0 + 192_000).toISOString(),
        cacheTtlSec: 3600,
        updatedAt: new Date(T0).toISOString(),
      },
      T0,
    );
    expect(c).toMatchObject({ state: 'warm', remainingMs: 192_000, estimated: false, ttlSec: 3600 });
    expect(fmtCache(c?.remainingMs ?? 0)).toBe('3:12');
  });
  it('estimates last report + 5 minutes without an expiry', () => {
    const c = cacheInfo({ cache: 'warm', updatedAt: new Date(T0).toISOString() }, T0 + 60_000);
    expect(c).toMatchObject({ state: 'warm', remainingMs: 240_000, estimated: true, ttlSec: 300 });
  });
  it('goes cold when the time is up, and stays cold when reported cold', () => {
    expect(cacheInfo({ cache: 'warm', updatedAt: new Date(T0).toISOString() }, T0 + 301_000)?.state).toBe(
      'cold',
    );
    expect(cacheInfo({ cache: 'cold', cacheExpiresAt: new Date(T0 + 9e6).toISOString() }, T0)?.state).toBe(
      'cold',
    );
  });
  it('knows nothing without a cache report', () => {
    expect(cacheInfo(undefined, T0)).toBeNull();
    expect(cacheInfo({}, T0)).toBeNull();
  });
  it('formats long countdowns', () => {
    expect(fmtCache(3_725_000)).toBe('1:02:05');
    expect(fmtCache(-5)).toBe('0:00');
  });
});

describe('re-read warning', () => {
  const cold = cacheInfo({ cache: 'cold' }, T0);
  const warm = cacheInfo({ cache: 'warm', updatedAt: new Date(T0).toISOString() }, T0);
  it('needs a cold cache and a big context', () => {
    expect(rereadWarning(cold, { usedTokens: 820_000, limitTokens: 1_000_000 })).toEqual({ tokens: 820_000 });
    expect(rereadWarning(warm, { usedTokens: 820_000, limitTokens: 1_000_000 })).toBeNull();
    expect(rereadWarning(null, { usedTokens: 820_000 })).toBeNull();
  });
  it('big = 150k tokens or half the window', () => {
    expect(rereadWarning(cold, { usedTokens: 150_000 })).not.toBeNull();
    expect(rereadWarning(cold, { usedTokens: 149_999 })).toBeNull();
    expect(rereadWarning(cold, { usedTokens: 100_000, limitTokens: 200_000 })).not.toBeNull();
    expect(rereadWarning(cold, { usedTokens: 40_000, limitTokens: 200_000 })).toBeNull();
  });
});

describe('plan extraction', () => {
  it('takes the newest plan and its in-progress step (activeForm first)', () => {
    const p = planProgress([
      plan(['old', 'completed']),
      user('2026-12-09T10:00:00Z'),
      plan(
        ['Read code', 'completed'],
        ['Run tests', 'in_progress', 'Running the test suite'],
        ['Ship', 'pending'],
      ),
    ]);
    expect(p).toMatchObject({ done: 1, total: 3, current: 1, title: 'Running the test suite' });
  });
  it('falls back to the first pending step, and to none when all are done', () => {
    expect(planProgress([plan(['a', 'completed'], ['b', 'pending'])])).toMatchObject({
      current: 1,
      title: 'b',
    });
    expect(planProgress([plan(['a', 'completed'])])).toMatchObject({ current: null, title: undefined });
  });
  it('is undefined without a plan', () => {
    expect(planProgress([user('2026-12-09T10:00:00Z')])).toBeUndefined();
    expect(planProgress([plan()])).toBeUndefined();
  });
});

describe('activity', () => {
  const base = { items: [] as ChatItem[], filesChanged: 0 };
  it('prefers the plan step, then the running tool, then the status line', () => {
    const p = planProgress([plan(['Run tests', 'in_progress', 'Running the test suite'])]);
    expect(deriveActivity({ ...base, state: 'running', plan: p })).toEqual({
      kind: 'working',
      text: 'Running the test suite',
    });
    expect(
      deriveActivity({
        ...base,
        state: 'running',
        items: [user('2026-12-09T10:00:00Z'), tool('Bash(npm test)', 'running')],
      }),
    ).toEqual({
      kind: 'working',
      text: 'Running npm test',
    });
    expect(deriveActivity({ ...base, state: 'running', statusLine: 'thinking' })).toEqual({
      kind: 'working',
      text: 'thinking',
    });
    expect(deriveActivity({ ...base, state: 'running', statusLine: 'running' })).toEqual({
      kind: 'working',
      text: 'Working',
    });
  });
  it('reports the outcome', () => {
    const items = [user('2026-12-09T10:00:00Z'), tool('x', 'completed', 'edit', '2026-12-09T10:12:00Z')];
    expect(lastTurnMs(items)).toBe(720_000);
    expect(deriveActivity({ ...base, items, state: 'idle', filesChanged: 9 })).toEqual({
      kind: 'done',
      text: 'Done in 12m · 9 files changed',
    });
    expect(deriveActivity({ ...base, items, state: 'idle', filesChanged: 1 }).kind).toBe('done');
    expect(deriveActivity({ ...base, state: 'stopped' })).toEqual({ kind: 'stopped', text: 'Stopped' });
    expect(deriveActivity({ ...base, state: 'error', statusLine: 'boom' })).toEqual({
      kind: 'failed',
      text: 'Failed: boom',
    });
    expect(deriveActivity({ ...base, state: 'idle' })).toEqual({ kind: 'ready', text: 'Ready' });
  });
  it('limit and approval win over the working state', () => {
    expect(
      deriveActivity({ ...base, state: 'running', limitHit: { windowId: 'session', resetsAt: 'x' } }),
    ).toEqual({ kind: 'paused', until: 'x' });
    expect(
      deriveActivity({ ...base, state: 'waiting', approval: { title: 'Bash', command: 'rm -rf dist/' } }),
    ).toEqual({
      kind: 'approval',
      text: 'Waiting for your approval',
      detail: 'rm -rf dist/',
    });
  });
  it('formats durations', () => {
    expect(fmtDuration(40_000)).toBe('40s');
    expect(fmtDuration(3_900_000)).toBe('1h 05m');
  });
});

describe('tooltip text', () => {
  const now = new Date(2026, 11, 9, 20, 56);
  it('formats reset times', () => {
    expect(fmtResetLong(new Date(2026, 11, 9, 23, 10).toISOString(), now)).toBe('23:10');
    expect(fmtResetLong(new Date(2026, 11, 11, 9, 0).toISOString(), now)).toBe('Fri 09:00');
    expect(fmtResetLong(undefined, now)).toBe('');
  });
  it('formats relative time', () => {
    expect(fmtIn(30_000)).toBe('<1m');
    expect(fmtIn(14 * 60_000)).toBe('14m');
    expect(fmtIn(134 * 60_000)).toBe('2h 14m');
    expect(fmtIn(50 * 3_600_000)).toBe('2d 2h');
  });
});

describe('withChildren', () => {
  const subs = { active: 2, waiting: 0, activeKinds: '2 sub-agents' };
  it('replaces Done while children run', () => {
    expect(withChildren({ kind: 'done', text: 'Done in 1m' }, subs)).toEqual({
      kind: 'working',
      text: 'Waiting on 2 sub-agents',
    });
    expect(withChildren({ kind: 'ready', text: 'Ready' }, { ...subs, waiting: 1 }).kind).toBe('approval');
  });
  it('leaves other states and idle children alone', () => {
    const w = { kind: 'working', text: 'x' } as const;
    expect(withChildren(w, subs)).toBe(w);
    const d = { kind: 'done', text: 'd' } as const;
    expect(withChildren(d, { ...subs, active: 0 })).toBe(d);
    expect(withChildren(d, null)).toBe(d);
  });
});
