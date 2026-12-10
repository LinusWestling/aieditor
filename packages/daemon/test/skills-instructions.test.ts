import { execFileSync } from 'node:child_process';
import { mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendDiff, withImport } from '../src/modules/skills/instructions.ts';
import { type Harness, makeHarness } from './skills-harness.ts';
import { emptyRepo } from './support/git.ts';

let h: Harness;
let repo: Awaited<ReturnType<typeof emptyRepo>>;
let repoPath: string;
let repoId: string;

beforeEach(async () => {
  h = await makeHarness();
  repo = await emptyRepo();
  repoPath = await realpath(repo.dir);
  repoId = (await h.rpc('repo.open', { path: repoPath })).id;
});
afterEach(async () => {
  await h.cleanup();
  await repo.cleanup();
});

const state = async (file: string) =>
  (await h.rpc('skills.instructions', { repoId })).find((f) => f.file === file);
const read = (f: string) => readFile(path.join(repoPath, f), 'utf8');

describe('skills.instructions', () => {
  it('reports missing files; an absent CLAUDE.md has no fix', async () => {
    const files = await h.rpc('skills.instructions', { repoId });
    expect(files).toEqual([
      { file: 'AGENTS.md', exists: false, state: 'missing' },
      { file: 'CLAUDE.md', exists: false, state: 'missing' },
      { file: 'GEMINI.md', exists: false, state: 'missing' },
    ]);
  });

  it('classifies canonical, imports and own-text', async () => {
    await repo.write('AGENTS.md', '# Rules\n');
    await repo.write('CLAUDE.md', '# Claude\n\n@AGENTS.md\n');
    await repo.write('GEMINI.md', '# Gemini only\nmention @AGENTS.md inline\n');
    expect(await state('AGENTS.md')).toEqual({ file: 'AGENTS.md', exists: true, state: 'canonical' });
    expect(await state('CLAUDE.md')).toEqual({ file: 'CLAUDE.md', exists: true, state: 'imports' });
    const g = await state('GEMINI.md');
    expect(g?.state).toBe('own-text');
    expect(g?.fix).toContain('--- a/GEMINI.md');
    expect(g?.fix).toContain('+@AGENTS.md');
  });

  it('accepts the import with CRLF endings and surrounding spaces', async () => {
    await repo.write('CLAUDE.md', 'x\r\n  @AGENTS.md  \r\n');
    expect((await state('CLAUDE.md'))?.state).toBe('imports');
  });

  it('treats CLAUDE.md as a link to AGENTS.md as already importing', async () => {
    await repo.write('AGENTS.md', '# Rules\n');
    await symlink('AGENTS.md', path.join(repoPath, 'CLAUDE.md'));
    expect((await state('CLAUDE.md'))?.state).toBe('imports');
    await expect(
      h.rpc('skills.instructions.fix', { repoId, file: 'CLAUDE.md' }).then(() => read('AGENTS.md')),
    ).resolves.toBe('# Rules\n');
  });

  it('does not offer a fix for a file that links out of the repo', async () => {
    const outside = path.join(h.home, 'outside.md');
    await writeFile(outside, 'secret\n');
    await symlink(outside, path.join(repoPath, 'GEMINI.md'));
    const g = await state('GEMINI.md');
    expect(g).toEqual({ file: 'GEMINI.md', exists: true, state: 'own-text' });
    expect(await h.call('skills.instructions.fix', { repoId, file: 'GEMINI.md' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(await readFile(outside, 'utf8')).toBe('secret\n');
  });
});

describe('skills.instructions.fix', () => {
  it('appends exactly the import and the shown diff applies cleanly with git', async () => {
    const original = `${Array.from({ length: 8 }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
    await repo.write('GEMINI.md', original);
    const diff = (await state('GEMINI.md'))?.fix as string;
    expect(diff).toBe(appendDiff('GEMINI.md', original));
    // the diff is a valid patch for the file as shown
    execFileSync('git', ['apply', '--check', '-'], { cwd: repoPath, input: diff });
    const files = await h.rpc('skills.instructions.fix', { repoId, file: 'GEMINI.md' });
    expect(await read('GEMINI.md')).toBe(`${original}\n@AGENTS.md\n`);
    expect(await read('GEMINI.md')).toBe(withImport(original));
    expect(files.find((f) => f.file === 'GEMINI.md')).toEqual({
      file: 'GEMINI.md',
      exists: true,
      state: 'imports',
    });
    // applying the same diff to a pristine copy gives the same result
    await repo.write('GEMINI.md', original);
    execFileSync('git', ['apply', '-'], { cwd: repoPath, input: diff });
    expect(await read('GEMINI.md')).toBe(`${original}\n@AGENTS.md\n`);
  });

  it('produces valid diffs for short files, no trailing newline and empty files', async () => {
    for (const text of ['one', 'one\n', 'a\nb\nc\nd\ne', '']) {
      await repo.write('CLAUDE.md', text);
      const diff = appendDiff('CLAUDE.md', text);
      execFileSync('git', ['apply', '--check', '-'], { cwd: repoPath, input: diff });
      execFileSync('git', ['apply', '-'], { cwd: repoPath, input: diff });
      expect(await read('CLAUDE.md')).toBe(withImport(text));
    }
  });

  it('refuses with conflict when the file changed after the diff was shown', async () => {
    await repo.write('CLAUDE.md', '# mine\n');
    await state('CLAUDE.md');
    await repo.write('CLAUDE.md', '# mine, edited meanwhile\n');
    expect(await h.call('skills.instructions.fix', { repoId, file: 'CLAUDE.md' })).toMatchObject({
      ok: false,
      error: { code: 'conflict' },
    });
    expect(await read('CLAUDE.md')).toBe('# mine, edited meanwhile\n');
    // after looking again the user can apply it
    await state('CLAUDE.md');
    await h.rpc('skills.instructions.fix', { repoId, file: 'CLAUDE.md' });
    expect(await read('CLAUDE.md')).toBe('# mine, edited meanwhile\n\n@AGENTS.md\n');
  });

  it('is a no-op when the import is already there and not_found for an absent file', async () => {
    await repo.write('CLAUDE.md', '@AGENTS.md\n');
    await h.rpc('skills.instructions.fix', { repoId, file: 'CLAUDE.md' });
    expect(await read('CLAUDE.md')).toBe('@AGENTS.md\n');
    expect(await h.call('skills.instructions.fix', { repoId, file: 'GEMINI.md' })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
  });

  it('is desktop-only, only accepts CLAUDE.md/GEMINI.md, and leaves a link target in the repo intact', async () => {
    await repo.write('CLAUDE.md', 'x\n');
    expect((await h.call('skills.instructions.fix', { repoId, file: 'CLAUDE.md' }, 'device')).ok).toBe(false);
    expect(await h.call('skills.instructions.fix', { repoId, file: 'AGENTS.md' as never })).toMatchObject({
      ok: false,
      error: { code: 'bad_request' },
    });
    // a link to another file inside the repo is written through, keeping the link
    await mkdir(path.join(repoPath, 'docs'));
    await repo.write('docs/claude.md', 'doc\n');
    await writeFile(path.join(repoPath, 'GEMINI.md'), '');
    await (await import('node:fs/promises')).rm(path.join(repoPath, 'GEMINI.md'));
    await symlink('docs/claude.md', path.join(repoPath, 'GEMINI.md'));
    await state('GEMINI.md');
    await h.rpc('skills.instructions.fix', { repoId, file: 'GEMINI.md' });
    expect(await read('docs/claude.md')).toBe('doc\n\n@AGENTS.md\n');
    expect(
      (await (await import('node:fs/promises')).lstat(path.join(repoPath, 'GEMINI.md'))).isSymbolicLink(),
    ).toBe(true);
  });
});
