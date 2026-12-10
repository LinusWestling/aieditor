import path from 'node:path';
import { EFFORT_ID_RE, HUB_LIMITS, type Settings } from '@aieditor/shared';
import { z } from 'zod';
import { fail } from '../../core/errors.ts';

const MODES = ['ask', 'accept-edits', 'plan', 'yolo'] as const;
const PROVIDERS = ['claude', 'codex', 'gemini', 'kimi'] as const;
const BACKENDS = [
  'claude-native',
  'claude-acp',
  'codex-acp',
  'antigravity-acp',
  'gemini-cli-acp',
  'kimi-acp',
] as const;

const mode = z.enum(MODES);

const backendEntry = z
  .object({
    enabled: z.boolean(),
    command: z
      .string()
      .min(1)
      .max(4096)
      .refine((s) => !s.includes('\0') && !/[\r\n]/.test(s), 'must be one line without NUL')
      .optional(),
    defaultMode: mode.optional(),
  })
  .strict();

const absoluteOrSibling = z.union([
  z.literal('sibling'),
  z
    .string()
    .min(1)
    .max(4096)
    .refine((s) => !s.includes('\0'), 'must not contain NUL')
    .refine(
      (s) => path.posix.isAbsolute(s) || path.win32.isAbsolute(s),
      "must be 'sibling' or an absolute path",
    ),
]);

const hostname = z.string().min(1).max(253);

/** Full value of each key, as stored. */
const FULL = {
  onboarded: z.boolean(),
  theme: z.enum(['system', 'dark', 'light']),
  defaultMode: mode,
  perProviderMode: z.object(shape(PROVIDERS, mode)).partial().strict(),
  defaultProvider: z.enum(PROVIDERS).nullable(),
  defaultModels: z
    .object(shape(PROVIDERS, z.string().min(1).max(200)))
    .partial()
    .strict(),
  defaultEfforts: z
    .object(shape(PROVIDERS, z.string().regex(EFFORT_ID_RE, 'not an effort level')))
    .partial()
    .strict(),
  backends: z.object(shape(BACKENDS, backendEntry)).partial().strict(),
  usageWarnPct: z.number().int().min(50).max(100),
  hub: z
    .object({
      maxDepth: z.number().int().min(1).max(HUB_LIMITS.maxDepth),
      maxRunningChildren: z.number().int().min(1).max(HUB_LIMITS.maxRunningChildren),
      maxRunningTotal: z.number().int().min(1).max(HUB_LIMITS.maxRunningTotal),
      autoArchive: z.boolean(),
      kimiAgentApproval: z.boolean(),
    })
    .strict(),
  worktreeRoot: absoluteOrSibling,
  remote: z
    .object({ provider: z.enum(['tailscale', 'cloudflare']).nullable(), hostname: hostname.optional() })
    .strict(),
} satisfies Record<keyof Settings, z.ZodType>;

function shape<K extends string, T extends z.ZodType>(keys: readonly K[], value: T): Record<K, T> {
  return Object.fromEntries(keys.map((k) => [k, value])) as Record<K, T>;
}

/** Keys of nested records: a patch deep-merges them one level and `null` deletes an entry. */
const NESTED = ['backends', 'perProviderMode', 'hub', 'remote'] as const;
type Nested = (typeof NESTED)[number];
const isNested = (k: string): k is Nested => (NESTED as readonly string[]).includes(k);

/** Shape of what a client may send for a nested key (entries optional, `null` deletes). */
const PATCH_NESTED: Record<Nested, z.ZodType> = {
  perProviderMode: z.object(shape(PROVIDERS, mode.nullable())).partial().strict(),
  backends: z.object(shape(BACKENDS, backendEntry.nullable())).partial().strict(),
  hub: z
    .object({
      maxDepth: FULL.hub.shape.maxDepth,
      maxRunningChildren: FULL.hub.shape.maxRunningChildren,
      maxRunningTotal: FULL.hub.shape.maxRunningTotal,
      autoArchive: FULL.hub.shape.autoArchive,
      kimiAgentApproval: FULL.hub.shape.kimiAgentApproval,
    })
    .partial()
    .strict(),
  remote: z
    .object({ provider: FULL.remote.shape.provider, hostname: hostname.nullable() })
    .partial()
    .strict(),
};

export const SETTING_KEYS = Object.keys(FULL) as Array<keyof Settings>;
const isKey = (k: string): k is keyof Settings => Object.hasOwn(FULL, k);

function describe(key: string, err: z.ZodError): string {
  const issue = err.issues[0];
  const where = issue?.path.length ? `${key}.${issue.path.join('.')}` : key;
  return `invalid value for "${where}": ${issue?.message ?? 'rejected'}`;
}

/**
 * Validate a patch against `current` and return the next settings. Unknown keys and invalid values throw
 * `bad_request` naming the key. Top-level keys replace, except backends/perProviderMode/hub/remote which
 * merge one level (a `null` entry in backends/perProviderMode, or `remote.hostname`, deletes it).
 */
export function applyPatch(current: Settings, patch: Record<string, unknown>): Settings {
  const next = structuredClone(current) as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (!isKey(key)) return fail('bad_request', `unknown setting "${key}"`, { key });
    if (isNested(key)) {
      const parsed = PATCH_NESTED[key].safeParse(value);
      if (!parsed.success) fail('bad_request', describe(key, parsed.error), { key });
      const merged: Record<string, unknown> = { ...(next[key] as Record<string, unknown>) };
      for (const [k, v] of Object.entries(parsed.data as Record<string, unknown>)) {
        const deletes =
          key === 'backends' || key === 'perProviderMode' || (key === 'remote' && k === 'hostname');
        if (v === null && deletes) delete merged[k];
        else merged[k] = v;
      }
      const checked = FULL[key].safeParse(merged);
      if (!checked.success) fail('bad_request', describe(key, checked.error), { key });
      next[key] = checked.data;
    } else {
      const parsed = FULL[key].safeParse(value);
      if (!parsed.success) fail('bad_request', describe(key, parsed.error), { key });
      next[key] = parsed.data;
    }
  }
  return next as unknown as Settings;
}

/**
 * Lenient reading of a stored file: every key that is missing or no longer valid falls back to the default,
 * nested records are completed from the defaults. Never throws.
 */
export function normalizeStored(stored: unknown, defaults: Settings): Settings {
  const out = structuredClone(defaults) as unknown as Record<string, unknown>;
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored))
    return out as unknown as Settings;
  for (const key of SETTING_KEYS) {
    let v = (stored as Record<string, unknown>)[key];
    if (v === undefined) continue;
    if ((key === 'hub' || key === 'remote') && typeof v === 'object' && v !== null) {
      const old = v as Record<string, unknown>;
      // Files written before the tree limit existed still carry the old default of 4 children:
      // that was never the user's pick, so it moves up to the new default.
      if (key === 'hub' && old.maxRunningTotal === undefined && old.maxRunningChildren === 4) {
        v = { ...old, maxRunningChildren: defaults.hub.maxRunningChildren };
      }
      v = { ...(defaults[key] as object), ...(v as object) };
    }
    const parsed = FULL[key].safeParse(v);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as unknown as Settings;
}
