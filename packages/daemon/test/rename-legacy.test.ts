import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LEGACY_APP_NAMES, LEGACY_REPO_CONFIG_DIRS, REPO_CONFIG_DIR } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { readRunConfigs } from '../src/modules/devserver/runconfig.ts';
import { addExcludeLine, EXCLUDE_MARKER, removeExcludeLine } from '../src/modules/skills/link.ts';
import { tempDir } from './support/tmp.ts';

/** D41: what a repo wrote under an earlier app name keeps working after the rename. */
const legacyDir = LEGACY_REPO_CONFIG_DIRS[0] as string;
const legacyMarker = `# ${LEGACY_APP_NAMES[0]} skill links`;
const web = { id: 'web', name: 'web', command: 'npm run dev', port: 3000 };

describe('after the rename', () => {
  it('reads run.json from the old per-repo folder when the new one has none', async () => {
    const repo = await tempDir();
    await mkdir(path.join(repo, legacyDir));
    await writeFile(path.join(repo, legacyDir, 'run.json'), JSON.stringify({ version: 1, configs: [web] }));
    expect((await readRunConfigs(repo)).map((c) => c.id)).toEqual(['web']);

    // The new folder wins once it exists.
    await mkdir(path.join(repo, REPO_CONFIG_DIR));
    await writeFile(
      path.join(repo, REPO_CONFIG_DIR, 'run.json'),
      JSON.stringify({ version: 1, configs: [] }),
    );
    expect(await readRunConfigs(repo)).toEqual([]);
  });

  it('adds skill links to the block written under the old name, and removes its marker with the last one', () => {
    const before = `${legacyMarker}\n/.claude/skills/a\n`;
    const added = addExcludeLine(before, '/.claude/skills/b');
    expect(added).toBe(`${legacyMarker}\n/.claude/skills/a\n/.claude/skills/b\n`);
    expect(added).not.toContain(EXCLUDE_MARKER);
    expect(removeExcludeLine(`${legacyMarker}\n/.claude/skills/a\n`, '/.claude/skills/a')).toBe('');
  });
});
