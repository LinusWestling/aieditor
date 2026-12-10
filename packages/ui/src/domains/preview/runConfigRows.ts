import type { DevServerConfig } from '@aieditor/shared';

/** An editable run-config row: `key` is a stable React key, so removing a middle row keeps the others' DOM/focus. */
export interface RunConfigRow {
  key: number;
  cfg: DevServerConfig;
}

let nextKey = 0;
export const toRows = (configs: DevServerConfig[]): RunConfigRow[] =>
  configs.map((cfg) => ({ key: nextKey++, cfg }));
export const addRow = (rows: RunConfigRow[], cfg: DevServerConfig): RunConfigRow[] => [
  ...rows,
  { key: nextKey++, cfg },
];
export const removeRow = (rows: RunConfigRow[], key: number): RunConfigRow[] =>
  rows.filter((r) => r.key !== key);
export const patchRow = (
  rows: RunConfigRow[],
  key: number,
  patch: Partial<DevServerConfig>,
): RunConfigRow[] => rows.map((r) => (r.key === key ? { ...r, cfg: { ...r.cfg, ...patch } } : r));

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'dev';

/** The configs to save: trimmed, with a unique id per row (new rows get one from their name). */
export function toConfigs(rows: RunConfigRow[]): DevServerConfig[] {
  const used = new Set<string>();
  return rows.map(({ cfg: r }) => {
    let id = r.id || slug(r.name);
    while (used.has(id)) id = `${id}-2`;
    used.add(id);
    return { ...r, id, name: r.name.trim(), command: r.command.trim() };
  });
}
