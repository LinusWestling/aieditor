import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStamp, localAppPath } from './localApp.mjs';

const base = { productName: 'Zebra', slug: 'zebra', release: '/r' };

describe('localAppPath', () => {
  it('finds the app electron-builder made for each OS and CPU', () => {
    expect(localAppPath({ ...base, platform: 'darwin', arch: 'arm64' })).toBe(
      path.join('/r/mac-arm64/Zebra.app'),
    );
    expect(localAppPath({ ...base, platform: 'darwin', arch: 'x64' })).toBe(path.join('/r/mac/Zebra.app'));
    expect(localAppPath({ ...base, platform: 'win32', arch: 'x64' })).toBe(
      path.join('/r/win-unpacked/Zebra.exe'),
    );
    expect(localAppPath({ ...base, platform: 'win32', arch: 'arm64' })).toBe(
      path.join('/r/win-arm64-unpacked/Zebra.exe'),
    );
    expect(localAppPath({ ...base, platform: 'linux', arch: 'x64' })).toBe(
      path.join('/r/linux-unpacked/zebra'),
    );
  });
});

describe('buildStamp', () => {
  it('changes with the commit and with uncommitted edits', () => {
    const clean = buildStamp('abc\n', '');
    expect(buildStamp('abc', '')).toBe(clean);
    expect(buildStamp('def', '')).not.toBe(clean);
    expect(buildStamp('abc', ' M packages/ui/src/x.ts\n')).not.toBe(clean);
  });
});
