import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { adoptShellPath } from '../src/core/shellPath.ts';
import { tempDir } from './support/tmp.ts';

/** A stand-in for the user's shell: a script that ignores its flags and runs `body`. */
async function fakeShell(body: string): Promise<string> {
  const file = path.join(await tempDir(), 'shell');
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

describe.skipIf(process.platform === 'win32')('adoptShellPath', () => {
  it("puts the shell's PATH first and keeps what was there, past rc file noise", async () => {
    const shell = await fakeShell(
      'echo "PATH=/noise"; export PATH="/home/me/.npm-global/bin:/usr/bin"; eval "$2"',
    );
    const env: NodeJS.ProcessEnv = { SHELL: shell, PATH: '/usr/bin:/bin' };
    await adoptShellPath(env);
    expect(env.PATH).toBe('/home/me/.npm-global/bin:/usr/bin:/bin');
  });

  it('leaves PATH alone when the shell fails or hangs', async () => {
    for (const body of ['exit 1', 'exec sleep 10']) {
      const env: NodeJS.ProcessEnv = { SHELL: await fakeShell(body), PATH: '/usr/bin' };
      await adoptShellPath(env, 200);
      expect(env.PATH).toBe('/usr/bin');
    }
  });
});
