/** Append `pattern` to a .gitignore body (once, on its own line). Returns null when it is already there. */
export function withIgnoreLine(content: string, pattern: string): string | null {
  const bare = pattern.replace(/\/$/, '');
  const has = content
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\//, '').replace(/\/$/, ''))
    .includes(bare);
  if (has) return null;
  const sep = content === '' || content.endsWith('\n') ? '' : '\n';
  return `${content}${sep}${pattern}\n`;
}
