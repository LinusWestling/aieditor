import path from 'node:path';
import { DEFAULT_APPROVAL_MODE, HUB_LIMITS, type Settings } from '@aieditor/shared';
import { readJson, writeJson } from '../../core/jsonFile.ts';

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  theme: 'system',
  defaultMode: DEFAULT_APPROVAL_MODE,
  perProviderMode: {},
  backends: {},
  usageWarnPct: 90,
  hub: { maxDepth: HUB_LIMITS.maxDepth, maxRunningChildren: HUB_LIMITS.maxRunningChildren },
  worktreeRoot: 'sibling',
  remote: { provider: null },
};

/** App settings in `<dataDir>/settings.json`. Never touches the CLIs' own config files (D34). */
export class SettingsStore {
  #file: string;
  #value: Settings = DEFAULT_SETTINGS;

  constructor(dataDir: string) {
    this.#file = path.join(dataDir, 'settings.json');
  }

  async load(): Promise<Settings> {
    const stored = await readJson<Partial<Settings>>(this.#file, {});
    this.#value = { ...DEFAULT_SETTINGS, ...stored };
    return this.#value;
  }

  get(): Settings {
    return this.#value;
  }

  /** Shallow merge of known top-level keys. Workstream "settings" adds per-key validation. */
  async patch(patch: Record<string, unknown>): Promise<Settings> {
    const next: Settings = { ...this.#value };
    for (const [k, v] of Object.entries(patch)) {
      if (k in DEFAULT_SETTINGS) (next as unknown as Record<string, unknown>)[k] = v;
    }
    this.#value = next;
    await writeJson(this.#file, next);
    return next;
  }
}
