import { describe, expect, it } from 'vitest';
import { shellLine } from './Terminal.tsx';

describe('shellLine (app:terminal-run argv → one shell line)', () => {
  it('leaves plain words bare and single-quotes the rest', () => {
    expect(shellLine(['/usr/local/bin/node', '--conditions=development', 'cli.ts', 'acp', '--login'])).toBe(
      '/usr/local/bin/node --conditions=development cli.ts acp --login',
    );
    expect(shellLine(['/Users/me/My Apps/claude', 'it’s'])).toBe(`'/Users/me/My Apps/claude' 'it’s'`);
  });

  it('cannot be escaped with quotes, $ or ;', () => {
    expect(shellLine(["a'b", '$(rm -rf ~)', 'x;y'])).toBe(`'a'\\''b' '$(rm -rf ~)' 'x;y'`);
  });
});
