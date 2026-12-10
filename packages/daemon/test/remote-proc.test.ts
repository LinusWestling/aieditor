import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { realRunner } from '../src/modules/remote/proc.ts';
import { eventually } from './support/eventually.ts';
import { tempDir } from './support/tmp.ts';

/** Resolves to 'hung' if `p` takes longer than `ms`. */
const within = <T>(p: Promise<T>, ms = 2000) =>
  Promise.race([p.then(() => 'done' as const), new Promise<'hung'>((r) => setTimeout(() => r('hung'), ms))]);

const missing = async () => path.join(await tempDir('aieditor-proc-'), 'no-such-binary');

describe('realRunner.spawn with a binary that does not exist', () => {
  it('stop() resolves when called before the spawn error is reported, and onExit fires once', async () => {
    const child = realRunner.spawn(await missing(), []);
    expect(child.pid).toBeUndefined();
    const codes: Array<number | null> = [];
    child.onExit((c) => codes.push(c));
    // Signalling a child without a pid would hit our own process group; stop must only wait.
    expect(await within(child.stop())).toBe('done');
    await eventually(() => codes.length === 1, { what: 'onExit' });
    await new Promise((r) => setTimeout(r, 50));
    expect(codes).toHaveLength(1);
  });

  it('stop() and late onExit subscribers settle after the spawn error was reported', async () => {
    const child = realRunner.spawn(await missing(), []);
    const lines: string[] = [];
    child.onLine((l) => lines.push(l));
    await eventually(() => lines.some((l) => l.includes('ENOENT')), { what: 'the spawn error line' });
    expect(await within(child.stop())).toBe('done');
    const late = await within(new Promise<void>((r) => child.onExit(() => r())));
    expect(late).toBe('done');
  });
});
