import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Longest message sent to the agent as it is. Longer ones (a pasted crash log) are saved to a file and the agent
 * gets the start, the end and the file's path. Well under claude-native's terminal limit (gate.ts
 * MAX_PROMPT_CHARS), leaving room for notes and the image note.
 */
export const INLINE_PROMPT_MAX = 50_000;
const HEAD = 3_000;
const TAIL = 1_500;

/** `<dataDir>/session-pastes/<sessionId>/`: long messages, kept as long as the session. */
export const pastesDir = (dataDir: string, sessionId: string): string =>
  path.join(dataDir, 'session-pastes', sessionId);

/** Cut at `i` without splitting a surrogate pair. */
const cutAt = (s: string, i: number): number => {
  const c = s.charCodeAt(i - 1);
  return c >= 0xd800 && c <= 0xdbff ? i - 1 : i;
};

/**
 * The text to send for a user message: itself when short enough, otherwise its start and end plus the path of a
 * file holding all of it. The file is named by its content, so a resend (retry, Send now) reuses it.
 */
export function inlinePrompt(dataDir: string, sessionId: string, text: string): string {
  if (text.length <= INLINE_PROMPT_MAX) return text;
  const dir = pastesDir(dataDir, sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 16);
  const file = path.join(dir, `message-${hash}.txt`);
  writeFileSync(file, text, { mode: 0o600 });
  const head = text.slice(0, cutAt(text, HEAD));
  const tail = text.slice(cutAt(text, text.length - TAIL));
  const omitted = text.length - head.length - tail.length;
  const lines = text.split('\n').length;
  return (
    `${head}\n\n[… ${omitted} characters omitted …]\n\n${tail}\n\n` +
    `(This message is ${text.length} characters, ${lines} lines: too long to send inline. ` +
    `The complete text is saved at ${file} — read that file for all of it.)`
  );
}

export const removePastes = (dataDir: string, sessionId: string): Promise<void> =>
  rm(pastesDir(dataDir, sessionId), { recursive: true, force: true });
