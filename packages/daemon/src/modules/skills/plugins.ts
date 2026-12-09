import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** One Claude Code plugin that is installed and turned on. */
export interface ClaudePlugin {
  /** `cloudflare` of `cloudflare@cloudflare`: the prefix Claude puts on its skills and servers. */
  name: string;
  /** The `name@marketplace` key. */
  id: string;
  dir: string;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

export async function readJson(file: string): Promise<Json | null> {
  try {
    const v = JSON.parse(await readFile(file, 'utf8')) as unknown;
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Enabled plugins: `installed_plugins.json` says where each one is, `enabledPlugins` in the user's
 * settings (then the repo's `.claude/settings.json` and `settings.local.json`, later wins) says which are on.
 */
export async function claudePlugins(claudeDir: string, repoPath?: string): Promise<ClaudePlugin[]> {
  const installed = await readJson(path.join(claudeDir, 'plugins', 'installed_plugins.json'));
  const list = isObj(installed?.plugins) ? (installed.plugins as Json) : {};
  const enabled: Record<string, boolean> = {};
  const settings = [path.join(claudeDir, 'settings.json')];
  if (repoPath)
    settings.push(
      path.join(repoPath, '.claude', 'settings.json'),
      path.join(repoPath, '.claude', 'settings.local.json'),
    );
  for (const f of settings) {
    const s = await readJson(f);
    if (isObj(s?.enabledPlugins))
      for (const [k, v] of Object.entries(s.enabledPlugins as Json)) enabled[k] = v === true;
  }
  const out: ClaudePlugin[] = [];
  for (const [id, raw] of Object.entries(list)) {
    if (!enabled[id]) continue;
    const entries = Array.isArray(raw) ? raw : [raw];
    // A project-scoped install only counts in its own repo.
    const e = entries.find(
      (x) =>
        isObj(x) &&
        typeof x.installPath === 'string' &&
        (x.scope !== 'project' || x.projectPath === repoPath),
    ) as Json | undefined;
    if (!e) continue;
    out.push({ id, name: id.split('@')[0] ?? id, dir: e.installPath as string });
  }
  return out;
}

/** A plugin's `mcpServers`: inline in plugin.json, a path from it, or `.mcp.json` at the plugin root. */
export async function pluginMcpServers(p: ClaudePlugin): Promise<Json> {
  const manifest = await readJson(path.join(p.dir, '.claude-plugin', 'plugin.json'));
  const decl = manifest?.mcpServers;
  const fromFile = async (rel: string) => {
    const f = await readJson(path.resolve(p.dir, rel));
    return isObj(f?.mcpServers) ? (f.mcpServers as Json) : (f ?? {});
  };
  if (isObj(decl)) return decl;
  if (typeof decl === 'string') return fromFile(decl);
  if (Array.isArray(decl)) {
    const all: Json = {};
    for (const d of decl) Object.assign(all, typeof d === 'string' ? await fromFile(d) : isObj(d) ? d : {});
    return all;
  }
  return fromFile('.mcp.json');
}
