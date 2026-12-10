import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { writeJson } from '../src/core/jsonFile.ts';
import { tempDir } from './support/tmp.ts';

const slowWrite = vi.hoisted(() => {
  let started = () => {};
  let release = () => {};
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { started, startedPromise, release, released };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    writeFile: async (file: string, data: string, options: { mode: number }) => {
      if (file.includes('slow.json.')) {
        slowWrite.started();
        await slowWrite.released;
      }
      return fs.writeFile(file, data, options);
    },
  };
});

describe('writeJson', () => {
  it('serializes simultaneous writes and preserves the last requested content', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'state.json');
    const values = Array.from({ length: 50 }, (_, index) => ({ index }));

    const writes = values.map((value) => writeJson(file, value));
    for (const value of values) value.index = -1;
    await Promise.all(writes);

    const text = await readFile(file, 'utf8');
    expect(JSON.parse(text)).toEqual({ index: 49 });
    expect(text).toBe('{\n  "index": 49\n}\n');
  });

  it('cleans up a failed write and allows the next save to succeed', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'state.json');
    await mkdir(file);

    await expect(writeJson(file, { failed: true })).rejects.toThrow();
    expect(await readdir(dir)).toEqual(['state.json']);

    await rm(file, { recursive: true });
    await writeJson(file, { recovered: true });
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ recovered: true });
    expect(await readdir(dir)).toEqual(['state.json']);
  });

  it('allows writes to different destinations to overlap', async () => {
    const dir = await tempDir();
    const slow = writeJson(path.join(dir, 'slow.json'), { file: 'slow' });
    await slowWrite.startedPromise;
    const fast = writeJson(path.join(dir, 'fast.json'), { file: 'fast' });
    let timer: NodeJS.Timeout | undefined;
    let completed: boolean;

    try {
      completed = await Promise.race([
        fast.then(() => true),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 1000);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
      slowWrite.release();
      await Promise.all([slow, fast]);
    }

    expect(completed).toBe(true);
    expect(JSON.parse(await readFile(path.join(dir, 'fast.json'), 'utf8'))).toEqual({ file: 'fast' });
    expect(JSON.parse(await readFile(path.join(dir, 'slow.json'), 'utf8'))).toEqual({ file: 'slow' });
  });
});
