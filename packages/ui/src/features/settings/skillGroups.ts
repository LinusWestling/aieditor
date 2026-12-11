/** Settings → Skills: a Claude Code plugin can bring dozens of skills, so they fold into one row per plugin. */
export interface GroupableSkill {
  source?: 'claude' | 'plugin';
  plugin?: string;
}

export function groupSkills<T extends GroupableSkill>(
  skills: readonly T[],
): { own: T[]; plugins: Array<{ name: string; skills: T[] }> } {
  const own: T[] = [];
  const byPlugin = new Map<string, T[]>();
  for (const s of skills) {
    if (s.source !== 'plugin') own.push(s);
    else byPlugin.set(s.plugin ?? 'plugin', [...(byPlugin.get(s.plugin ?? 'plugin') ?? []), s]);
  }
  const plugins = [...byPlugin].map(([name, list]) => ({ name, skills: list }));
  plugins.sort((a, b) => a.name.localeCompare(b.name));
  return { own, plugins };
}

/** Codex, Gemini and Kimi read `.agents/skills`; Claude-only skills (its own folder, plugins) they don't. */
export const othersRead = (s: GroupableSkill): boolean => !s.source;
