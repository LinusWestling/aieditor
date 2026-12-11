import type { SessionRegistry } from './registry.ts';

/**
 * Delete archived sessions for good (session.delete): chat, images and pastes, with their children.
 * Only archived sessions go, and only when nothing below them is still active: an unarchived child
 * would otherwise be removed with its parent. Returns how many sessions were removed in all.
 */
export async function deleteArchived(
  reg: Pick<SessionRegistry, 'list' | 'get' | 'close'>,
  ids: readonly string[],
): Promise<number> {
  const all = reg.list();
  const activeBelow = (id: string): boolean =>
    all.some((c) => c.parentId === id && (!c.archived || activeBelow(c.id)));
  const before = new Set(all.map((s) => s.id));
  for (const id of ids) {
    const s = reg.get(id);
    if (!s?.archived || activeBelow(id)) continue;
    await reg.close(id);
  }
  const left = new Set(reg.list().map((s) => s.id));
  return [...before].filter((id) => !left.has(id)).length;
}
