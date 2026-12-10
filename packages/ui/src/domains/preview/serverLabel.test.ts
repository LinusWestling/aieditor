import { describe, expect, it } from 'vitest';
import { serverLabel } from './DevServerPane.tsx';

describe('serverLabel', () => {
  it('names the program, not the runtime', () => {
    expect(serverLabel('node /repo/node_modules/.bin/vite --port 5173')).toBe('vite');
    expect(serverLabel('node /repo/node_modules/next/dist/bin/next dev')).toBe('next');
    expect(serverLabel('python3 -m http.server 8000')).toBe('http.server');
    expect(serverLabel('/usr/local/bin/hugo server')).toBe('hugo');
    expect(serverLabel('node server.cjs')).toBe('server');
  });
});
