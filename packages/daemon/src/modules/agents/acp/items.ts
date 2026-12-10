import { randomUUID } from 'node:crypto';

/** A system line in the chat (warnings, notices) with an optional code the UI keys cards on. */
export function sys(level: 'info' | 'warn' | 'error', text: string, code?: string) {
  return {
    kind: 'system' as const,
    id: randomUUID(),
    at: new Date().toISOString(),
    level,
    text,
    ...(code ? { code } : {}),
  };
}
