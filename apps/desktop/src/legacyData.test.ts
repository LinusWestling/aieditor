import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { adoptLegacyData } from './legacyData.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function appData(): string {
  const d = mkdtempSync(path.join(os.tmpdir(), 'legacy-data-'));
  dirs.push(d);
  return d;
}

describe('adoptLegacyData', () => {
  it('moves the old data folder to the new name and links the old path to it', () => {
    const root = appData();
    mkdirSync(path.join(root, 'old'));
    writeFileSync(path.join(root, 'old', 'settings.json'), '{"a":1}');
    expect(adoptLegacyData(root, 'New', ['old'])).toBe(path.join(root, 'old'));
    expect(readFileSync(path.join(root, 'New', 'settings.json'), 'utf8')).toBe('{"a":1}');
    expect(readlinkSync(path.join(root, 'old'))).toBe(path.join(root, 'New'));
    // The old absolute path still reaches the file.
    expect(readFileSync(path.join(root, 'old', 'settings.json'), 'utf8')).toBe('{"a":1}');
  });

  it('leaves everything alone when the new folder exists or there is no old one', () => {
    const root = appData();
    mkdirSync(path.join(root, 'New'));
    mkdirSync(path.join(root, 'old'));
    expect(adoptLegacyData(root, 'New', ['old'])).toBeNull();
    expect(readlinkSync.bind(null, path.join(root, 'old'))).toThrow(); // still a real folder
    expect(adoptLegacyData(appData(), 'New', ['old'])).toBeNull();
  });
});
