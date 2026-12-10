/**
 * Hub step language shared by both transports: `{{…}}` templates over saved results, the `follow`
 * rule (keep calling `wait` while an approval is pending), `save` and the `then` / `denied` branches.
 */
import type { Step } from '../scenarios.ts';
import type { McpCallResult } from './mcpClient.ts';

export type HubStep = Extract<Step, { type: 'hub' }>;

/**
 * Resolve `{{name.path.0.field}}` placeholders in scenario args against saved hub results.
 * A string that is only one placeholder keeps the value's type. With `only`, placeholders whose first
 * segment is not `only` are left as written (filled later).
 */
export function fillArgs(value: unknown, saved: Record<string, unknown>, only?: string): unknown {
  const skip = (p: string) => only !== undefined && p.trim().split('.')[0] !== only;
  if (typeof value === 'string') {
    const whole = value.match(/^\{\{([^}]+)\}\}$/);
    if (whole) return skip(whole[1] as string) ? value : lookup(saved, whole[1] as string);
    return value.replace(/\{\{([^}]+)\}\}/g, (m, p: string) =>
      skip(p) ? m : String(lookup(saved, p) ?? ''),
    );
  }
  if (Array.isArray(value)) return value.map((v) => fillArgs(v, saved, only));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillArgs(v, saved, only)]));
  return value;
}

function lookup(root: Record<string, unknown>, p: string): unknown {
  let cur: unknown = root;
  for (const key of p.trim().split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/**
 * The next call a `follow` step makes after `result`, or null when the step is done: a pending or
 * queued spawn turns into `wait {request_id}`; a `wait {session_id}` that timed out waits again.
 */
export function hubFollowUp(
  tool: string,
  args: Record<string, unknown>,
  result: McpCallResult,
): { tool: string; args: Record<string, unknown>; reason: 'approval' | 'timeout' } | null {
  const d = (result.data ?? {}) as { status?: string; request_id?: string; timed_out?: boolean };
  if ((d.status === 'pending' || d.status === 'queued') && d.request_id)
    return { tool: 'wait', args: { request_id: d.request_id }, reason: 'approval' };
  if (tool === 'wait' && 'session_id' in args && d.timed_out) return { tool, args, reason: 'timeout' };
  return null;
}

/** What `save` stores: list_sessions results also get `others` (everyone but the caller) for templates. */
export function savedResult(data: unknown): unknown {
  const d = data as { sessions?: { you?: boolean }[] };
  if (!Array.isArray(d?.sessions)) return data;
  return { ...d, others: d.sessions.filter((s) => !s.you) };
}

/** The `then` / `denied` steps for this outcome, with `{{result.…}}` filled in. */
export function hubBranch(step: HubStep, last: McpCallResult | undefined): Step[] | null {
  if (!last) return null;
  const data = (last.data ?? {}) as { status?: string; reason?: string };
  const denied = last.isError || data.status === 'denied';
  const steps = denied ? step.denied : step.then;
  if (!steps) return null;
  const result = { ...data, reason: data.reason ?? last.text, text: last.text };
  // Nested hub branches keep their own {{result}} for their own call.
  return steps.map((s) => {
    if (s.type !== 'hub') return fillArgs(s, { result }, 'result') as Step;
    const { then, denied, ...rest } = s;
    return {
      ...(fillArgs(rest, { result }, 'result') as typeof rest),
      ...(then ? { then } : {}),
      ...(denied ? { denied } : {}),
    };
  });
}
