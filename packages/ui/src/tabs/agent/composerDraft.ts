/**
 * Unsent composer text, kept per conversation (a session id, or `new:<repoId>` for the new-session draft) so
 * it survives redraws, switching chats and reloads. Cleared once the message is sent.
 */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = 'composer-draft:';

function local(): DraftStorage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export function readDraft(key: string | undefined, s: DraftStorage | null = local()): string {
  if (!key || !s) return '';
  try {
    return s.getItem(PREFIX + key) ?? '';
  } catch {
    return '';
  }
}

export function writeDraft(key: string | undefined, text: string, s: DraftStorage | null = local()): void {
  if (!key || !s) return;
  try {
    if (text) s.setItem(PREFIX + key, text);
    else s.removeItem(PREFIX + key);
  } catch {}
}

/**
 * The composer's key changed under it (the new-session draft moved to another repository). The new key's
 * own draft wins and the old text stays under the old key; with none there, the text moves along.
 * Returns the text to show.
 */
export function switchDraft(
  from: string | undefined,
  to: string | undefined,
  text: string,
  s: DraftStorage | null = local(),
): string {
  const own = readDraft(to, s);
  if (own) {
    writeDraft(from, text, s);
    return own;
  }
  writeDraft(from, '', s);
  writeDraft(to, text, s);
  return text;
}

/** How long typing pauses before the text is written (every keystroke would write storage). */
export const DRAFT_SAVE_MS = 300;
