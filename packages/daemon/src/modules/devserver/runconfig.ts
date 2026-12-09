import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { type DevServerConfig, REPO_CONFIG_DIR } from '@aieditor/shared';
import { z } from 'zod';
import { fail } from '../../core/errors.ts';
import { writeJson } from '../../core/jsonFile.ts';
import { resolveInside } from '../../core/paths.ts';

const entry = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().min(1).max(100),
    command: z.string().min(1).max(2000),
    cwd: z.string().max(4096).optional(),
    port: z.number().int().min(1).max(65535),
    env: z.record(z.string(), z.string()).optional(),
    phone: z.boolean().optional(),
  })
  .strip();
const file = z.union([z.object({ version: z.literal(1), configs: z.array(entry) }), z.array(entry)]);

export const runJsonPath = (repoRoot: string): string => path.join(repoRoot, REPO_CONFIG_DIR, 'run.json');

/** Read `.<APP_NAME>/run.json`. A missing file is an empty list; a malformed one is a bad_request with the reason. */
export async function readRunConfigs(repoRoot: string): Promise<DevServerConfig[]> {
  let text: string;
  try {
    text = await readFile(runJsonPath(repoRoot), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail('bad_request', `${REPO_CONFIG_DIR}/run.json is not valid JSON`);
  }
  const parsed = file.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return fail(
      'bad_request',
      `${REPO_CONFIG_DIR}/run.json: ${i?.path.join('.') ?? ''} ${i?.message ?? 'invalid'}`,
    );
  }
  return Array.isArray(parsed.data) ? parsed.data : parsed.data.configs;
}

export async function writeRunConfigs(
  repoRoot: string,
  configs: DevServerConfig[],
): Promise<DevServerConfig[]> {
  const ids = new Set<string>();
  for (const c of configs) {
    if (ids.has(c.id)) fail('bad_request', `duplicate config id "${c.id}"`);
    ids.add(c.id);
    if (c.cwd) await resolveInside(repoRoot, c.cwd);
  }
  await mkdir(path.dirname(runJsonPath(repoRoot)), { recursive: true });
  await writeJson(runJsonPath(repoRoot), { version: 1, configs });
  return configs;
}
