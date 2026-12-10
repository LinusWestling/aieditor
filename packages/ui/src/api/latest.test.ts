import { describe, expect, it } from 'vitest';
import { latest } from './latest.ts';

/** Resolve-later promise for ordering tests. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('latest', () => {
  it('applies only the newest request when an older one resolves last', async () => {
    const l = latest();
    const applied: string[] = [];
    const a = deferred<string>();
    const b = deferred<string>();
    const run = async (p: Promise<string>) => {
      const ok = l.begin();
      const v = await p;
      if (ok()) applied.push(v);
    };
    const ra = run(a.promise);
    const rb = run(b.promise);
    b.resolve('new');
    await rb;
    a.resolve('old');
    await ra;
    expect(applied).toEqual(['new']);
  });

  it('cancel() drops the request in flight', () => {
    const l = latest();
    const ok = l.begin();
    expect(ok()).toBe(true);
    l.cancel();
    expect(ok()).toBe(false);
    expect(l.begin()()).toBe(true);
  });
});
