import { randomUUID } from 'node:crypto';
import { type ChatItem, type SessionSummary, summarizeTools } from '@aieditor/shared';

/** A transcript keeps its newest items only. */
export const MAX_ITEMS = 5000;

/** A session's transcript: items in order and where each id sits (for in-place replacement). */
export interface Timeline {
  items: ChatItem[];
  index: Map<string, number>;
}

export const now = () => new Date().toISOString();

export function indexItems(items: ChatItem[]): Map<string, number> {
  return new Map(items.map((it, i) => [it.id, i]));
}

export function findItem(t: Timeline, id: string): ChatItem | undefined {
  const at = t.index.get(id);
  return at === undefined ? undefined : t.items[at];
}

/** Replace the item with this id, else append it (dropping the oldest past MAX_ITEMS). Returns what happened. */
export function putItem(t: Timeline, item: ChatItem): 'append' | 'replace' {
  const at = t.index.get(item.id);
  if (at !== undefined) {
    t.items[at] = item;
    return 'replace';
  }
  t.items.push(item);
  t.index.set(item.id, t.items.length - 1);
  if (t.items.length > MAX_ITEMS) {
    t.items.splice(0, t.items.length - MAX_ITEMS);
    t.index = indexItems(t.items);
  }
  return 'append';
}

/** Mark running tool calls (and streaming replies) of a stopped session as finished; `replaced` sees each change. */
export function settleItems(t: Timeline, replaced?: (item: ChatItem) => void): void {
  t.items.forEach((it, i) => {
    let item: ChatItem;
    if (it.kind === 'tool' && ['pending', 'running', 'awaiting-permission'].includes(it.toolCall.status)) {
      item = {
        ...it,
        toolCall: { ...it.toolCall, status: 'cancelled', endedAt: it.toolCall.endedAt ?? now() },
      };
    } else if (it.kind === 'agent' && it.streaming) {
      item = { ...it, streaming: false };
    } else return;
    t.items[i] = item;
    replaced?.(item);
  });
}

/** The sidebar's one-line command (`recent` / `toolCount`) for this transcript, or null when unchanged. */
export function recentPatch(
  items: ChatItem[],
  summary: SessionSummary,
): Pick<SessionSummary, 'recent' | 'toolCount'> | null {
  const { recent, total } = summarizeTools(items);
  const old = summary.recent;
  if (summary.toolCount === total && JSON.stringify(old ?? []) === JSON.stringify(recent)) return null;
  return { recent, toolCount: total };
}

export function systemItem(level: 'info' | 'warn' | 'error', text: string, code?: string): ChatItem {
  return { kind: 'system', id: randomUUID(), at: now(), level, text, ...(code ? { code } : {}) };
}
