import type { DevServerConfig } from '@aieditor/shared';
import { describe, expect, it } from 'vitest';
import { addRow, patchRow, removeRow, toConfigs, toRows } from './runConfigRows.ts';

const cfg = (name: string): DevServerConfig => ({ id: '', name, command: 'npm run dev', port: 3000 });

describe('run config rows', () => {
  it('keeps each row its key when a middle row is removed', () => {
    const rows = toRows([cfg('a'), cfg('b'), cfg('c')]);
    const [ka, kb, kc] = rows.map((r) => r.key);
    const left = removeRow(rows, kb as number);
    expect(left.map((r) => [r.key, r.cfg.name])).toEqual([
      [ka, 'a'],
      [kc, 'c'],
    ]);
  });

  it('gives added rows fresh keys and patches by key', () => {
    const rows = addRow(toRows([cfg('a')]), cfg(''));
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    const next = patchRow(rows, rows[1]?.key as number, { name: 'web' });
    expect(next.map((r) => r.cfg.name)).toEqual(['a', 'web']);
  });

  it('saves trimmed configs with unique ids', () => {
    const out = toConfigs(toRows([cfg(' Web App '), cfg('web app'), { ...cfg('x'), id: 'keep' }]));
    expect(out.map((c) => [c.id, c.name])).toEqual([
      ['web-app', 'Web App'],
      ['web-app-2', 'web app'],
      ['keep', 'x'],
    ]);
  });
});
