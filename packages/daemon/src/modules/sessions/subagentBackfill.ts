import path from 'node:path';
import type { ChatItem, SessionSummary } from '@aieditor/shared';
import {
  buildSubagentItems,
  locateSubagentFile,
  readSubagentFile,
  readSubagentMeta,
  subagentTitle,
} from '../agents/claude-native/subagent.ts';
import type { Entry } from './store.ts';

export interface BackfillDeps {
  /** Claude Code's config dir (default `~/.claude`). */
  claudeDir: string | undefined;
  get(id: string): Entry | undefined;
  update(e: Entry, patch: Partial<SessionSummary>): void;
  append(e: Entry, item: ChatItem): void;
}

/**
 * Finished Claude sub-agents whose chat has no task prompt yet (saved by an older build, or the app
 * was closed mid-run) get their transcript from Claude's own sub-agent file. Items already there
 * (tool cards from hooks, the final report) are kept; the rest are merged by id, the timeline sorts by time.
 */
export async function backfillSubagents(entries: Entry[], deps: BackfillDeps): Promise<void> {
  for (const e of entries) {
    const s = e.summary;
    if (s.origin !== 'subagent' || s.backend !== 'claude-native' || !s.externalId || !s.parentId) continue;
    if (['starting', 'running', 'waiting'].includes(s.state)) continue;
    const bare = !e.userTitle && !s.agentType;
    if (!bare && e.items.some((i) => i.kind === 'user')) continue;
    const parentSid = deps.get(s.parentId)?.summary.externalId;
    if (!parentSid) continue;
    const file = await locateSubagentFile({
      root: deps.claudeDir,
      parentSessionId: parentSid,
      agentId: s.externalId,
      agentType: s.agentType ?? s.title,
      createdAt: s.createdAt,
    });
    // Saved with the bare agent type as title: take the task description from Claude's meta.json.
    if (file && bare && !e.userTitle) {
      const meta = await readSubagentMeta(path.dirname(file), s.externalId);
      if (meta?.description && (meta.agentType === s.title || s.title === 'Sub-agent'))
        deps.update(e, {
          title: subagentTitle({ description: meta.description }),
          ...(meta.agentType ? { agentType: meta.agentType } : {}),
        });
    }
    if (e.items.some((i) => i.kind === 'user')) continue;
    const text = file ? await readSubagentFile(file) : null;
    if (!text) continue;
    const reports = new Set(
      e.items.filter((i) => i.kind === 'agent').map((i) => (i as { text: string }).text.trim()),
    );
    for (const it of buildSubagentItems(text, s.id, s.worktreePath)) {
      if (e.index.has(it.id)) continue;
      if (it.kind === 'agent' && reports.has(it.text.trim())) continue;
      deps.append(e, it);
    }
  }
}
