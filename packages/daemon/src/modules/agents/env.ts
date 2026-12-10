/**
 * Base environment for agent CLIs (session children and probes): every defined variable of `base`
 * except a parent Claude session's `CLAUDE*` vars (CLAUDECODE included), which must never reach a CLI.
 * Terminal PTYs use their own policy (terminal ptyEnv).
 */
export function agentEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && !k.startsWith('CLAUDE')) out[k] = v;
  }
  return out;
}
