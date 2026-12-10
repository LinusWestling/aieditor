/** The daemon's `claude` command line: flags, the prompt after `--`, and `--mcp-config` servers. */
import type { McpServerSpec } from '../scenario/mcpClient.ts';

export function parseArgs(argv: string[]) {
  const o: Record<string, string | boolean> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    const eq = a.match(/^(--[a-z-]+)=(.*)$/);
    if (eq) o[eq[1] as string] = eq[2] as string;
    else if (a.startsWith('--')) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        o[a] = next;
        i++;
      } else o[a] = true;
    } else rest.push(a);
  }
  return { opts: o, prompt: rest.join(' ').trim() };
}

export function mcpServersFrom(config: unknown, env: NodeJS.ProcessEnv): McpServerSpec[] {
  const servers =
    (config as { mcpServers?: Record<string, Record<string, unknown>> } | null)?.mcpServers ?? {};
  const expand = (v: string) => v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, n: string) => env[n] ?? '');
  return Object.entries(servers).map(([name, s]) => {
    const spec: McpServerSpec = { name };
    if (typeof s.type === 'string') spec.type = s.type as McpServerSpec['type'];
    if (typeof s.url === 'string') spec.url = expand(s.url);
    if (typeof s.command === 'string') spec.command = s.command;
    if (Array.isArray(s.args)) spec.args = s.args.map(String);
    if (s.headers && typeof s.headers === 'object')
      spec.headers = Object.entries(s.headers as Record<string, string>).map(([k, v]) => ({
        name: k,
        value: expand(v),
      }));
    if (s.env && typeof s.env === 'object')
      spec.env = Object.entries(s.env as Record<string, string>).map(([k, v]) => ({
        name: k,
        value: expand(v),
      }));
    if (!spec.type) spec.type = spec.url ? 'http' : 'stdio';
    return spec;
  });
}
