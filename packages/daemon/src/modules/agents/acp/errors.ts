import { RpcFailure } from '../../../core/errors.ts';
import { JsonRpcError } from './jsonrpc.ts';
import type { AgentProcess } from './process.ts';

/** Turn a failed start into a typed error the registry shows (ag-login, ag-crash). */
export function classifyStartError(e: unknown, proc: AgentProcess): RpcFailure {
  const kind = classify(e);
  const msg = e instanceof Error ? e.message : String(e);
  if (kind.code === 'auth-expired') return new RpcFailure('agent_failed', msg, { code: 'auth-expired' });
  if (String(msg).includes('ENOENT'))
    return new RpcFailure('unsupported', 'agent CLI not found', { code: 'not-installed' });
  return new RpcFailure('agent_failed', msg, { code: 'crashed', stderr: proc.tail() });
}

export interface ErrorClass {
  code: 'auth-expired' | 'rate-limited' | 'limit' | 'agent-error';
  retryAfterSec?: number;
  /** ISO time the used-up window resets, when the agent says (usage limit). */
  resetsAt?: string;
}

/** Sort an agent error into the failure screens: login (ag-login), 429 (ag-rate), used-up window (ag-limit). */
export function classify(e: unknown): ErrorClass {
  const msg = e instanceof Error ? e.message : String(e);
  const data = (e instanceof JsonRpcError ? e.data : undefined) as Record<string, unknown> | undefined;
  const code = e instanceof JsonRpcError ? e.code : undefined;
  const kind = typeof data?.kind === 'string' ? data.kind : typeof data?.type === 'string' ? data.type : '';
  // Signed in, but the plan lacks this model (Kimi: "Authentication required: Your current subscription does
  // not have access to …"). Not a login problem: signing in again cannot fix it, so show it as it is.
  if (
    /(subscription|plan) does not (have access|include)|not available (on|in) your (plan|subscription)|upgrade to (a )?higher[- ]tier/i.test(
      msg,
    )
  )
    return { code: 'agent-error' };
  if (
    kind === 'auth_required' ||
    code === -32000 ||
    /auth(entication)?[_ ]required|signed out|not logged in|expired|log ?in again|run `?\w+ login/i.test(msg)
  ) {
    return { code: 'auth-expired' };
  }
  const retry = Number(data?.retryAfter ?? data?.retry_after ?? data?.retryAfterSec);
  if (
    code === -32003 ||
    kind === 'quota' ||
    kind === 'usage_limit' ||
    /usage limit|quota (exceeded|reached)|limit reached/i.test(msg)
  ) {
    if (!(kind === 'rate_limit' || code === 429))
      return {
        code: 'limit',
        ...(retry > 0 ? { retryAfterSec: retry } : {}),
        ...(typeof data?.resetsAt === 'string' ? { resetsAt: data.resetsAt } : {}),
      };
  }
  if (
    kind === 'rate_limit' ||
    code === 429 ||
    /\b429\b|rate.?limit|RESOURCE_EXHAUSTED|too many requests/i.test(msg)
  ) {
    return { code: 'rate-limited', retryAfterSec: retry > 0 ? retry : 15 };
  }
  return { code: 'agent-error' };
}
