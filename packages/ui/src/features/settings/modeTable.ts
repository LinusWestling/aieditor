import type { ApprovalMode, BackendId, ModeMapping } from '@aieditor/shared';

export const MODE_LABEL: Record<ApprovalMode, { label: string; icon: string }> = {
  ask: { label: 'Ask all', icon: 'shield' },
  'accept-edits': { label: 'Accept edits', icon: 'edit' },
  plan: { label: 'Plan', icon: 'clock' },
  yolo: { label: 'Yolo', icon: 'bolt' },
};
export const MODES: ApprovalMode[] = ['ask', 'accept-edits', 'plan', 'yolo'];

export const BACKEND_LABEL: Record<BackendId, { name: string; how: string }> = {
  'claude-native': { name: 'Claude Code · native', how: 'launch flag --permission-mode' },
  'claude-acp': { name: 'Claude Code · API key', how: 'ACP session mode' },
  'codex-acp': { name: 'Codex', how: 'ACP mode at start' },
  'antigravity-acp': { name: 'Gemini · Antigravity', how: 'ACP mode at start' },
  'gemini-cli-acp': { name: 'Gemini · Gemini CLI', how: 'ACP mode at start' },
  'kimi-acp': { name: 'Kimi Code', how: 'ACP mode at start' },
  'minimax-acp': { name: 'MiniMax Code', how: 'ACP permission and session modes' },
};

/** Static copy of ARCHITECTURE §5, used until `agents.list` reports each CLI's own mode names at runtime. */
export const STATIC_MODES: Record<BackendId, ModeMapping[]> = {
  'claude-native': [
    { mode: 'ask', native: 'default' },
    { mode: 'accept-edits', native: 'acceptEdits' },
    { mode: 'plan', native: 'plan' },
    { mode: 'yolo', native: 'bypassPermissions' },
  ],
  'claude-acp': [
    { mode: 'ask', native: 'default' },
    { mode: 'accept-edits', native: 'acceptEdits' },
    { mode: 'plan', native: 'plan' },
    { mode: 'yolo', native: 'bypassPermissions' },
  ],
  'codex-acp': [
    { mode: 'ask', native: 'read-only' },
    { mode: 'accept-edits', native: 'workspace-write' },
    { mode: 'plan', native: null, note: 'no plan mode over ACP' },
    { mode: 'yolo', native: 'agent-full-access' },
  ],
  'antigravity-acp': [
    { mode: 'ask', native: null, unverified: true },
    { mode: 'accept-edits', native: 'accept-edits', unverified: true },
    { mode: 'plan', native: null, unverified: true },
    { mode: 'yolo', native: null, unverified: true },
  ],
  'gemini-cli-acp': [
    { mode: 'ask', native: 'default' },
    { mode: 'accept-edits', native: 'autoEdit' },
    { mode: 'plan', native: 'plan' },
    { mode: 'yolo', native: 'yolo' },
  ],
  'kimi-acp': [
    { mode: 'ask', native: null, note: 'no stricter mode than default' },
    { mode: 'accept-edits', native: 'default' },
    { mode: 'plan', native: 'plan' },
    { mode: 'yolo', native: 'yolo' },
  ],
  'minimax-acp': [
    { mode: 'ask', native: 'default' },
    { mode: 'accept-edits', native: 'auto', note: 'MiniMax can also auto-approve other tool calls' },
    { mode: 'plan', native: 'plan' },
    { mode: 'yolo', native: 'bypassPermissions' },
  ],
};
