/**
 * Step handlers beyond plain tool calls: failures (crash, expired login, rate limit, usage limit,
 * quota) and hub calls. Kept apart from the runner so the turn logic stays protocol-only.
 */
import { RPC, RpcError } from '../jsonrpc.ts';
import type { Step } from '../scenarios.ts';
import type { MockAcpAgent } from './agent.ts';
import type { RunnerHost, Target, Turn } from './runner.ts';

const textBlock = (text: string) => ({ type: 'content', content: { type: 'text', text } });

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function extensions(agent: MockAcpAgent): NonNullable<RunnerHost['extra']> {
  return async (turn: Turn, step: Step, t: Target) => {
    if (step.type === 'fail') {
      await fail(agent, turn, step, t);
      return true;
    }
    if (step.type === 'hub') {
      await hubOffline(turn, step, t);
      return true;
    }
    return false;
  };
}

async function fail(agent: MockAcpAgent, turn: Turn, step: Extract<Step, { type: 'fail' }>, t: Target) {
  switch (step.kind) {
    case 'crash': {
      // The CLI dies mid-turn: last words on stderr, exit 1, no response to session/prompt.
      agent.stderr(
        `${step.message ?? 'Error: worker exited unexpectedly (code 1)\n    at Turn.run (agent.js:412:11)'}\n`,
      );
      await turn.sleep(50);
      agent.exit(1);
      await new Promise(() => {}); // never resolves; the process is gone
      return;
    }
    case 'auth': {
      agent.expireLogin();
      agent.peer.notify('auth/status_update', { state: 'unauthenticated' });
      throw new RpcError(
        RPC.authRequired,
        step.message ?? 'Authentication required: your login has expired',
        {
          authMethods: agent.persona.authMethods.map((m) => m.id),
        },
      );
    }
    case 'rate': {
      const sec = step.retryAfterSec ?? 20;
      turn.send(t, {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: `\n${step.message ?? `429 Too Many Requests. Retrying in ${sec}s (attempt 1/5)…`}\n`,
        },
        _meta: { rateLimit: { status: 429, retryAfterSec: sec, attempt: 1, maxAttempts: 5 } },
      });
      await turn.sleep(sec * 1000);
      turn.send(t, {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Retrying now.\n' },
        _meta: { rateLimit: { status: 'retrying', attempt: 2, maxAttempts: 5 } },
      });
      return;
    }
    case 'usage-limit': {
      const resetsAt = Date.now() + (step.resetsInMin ?? 95) * 60_000;
      const u = t.rec.usage;
      u.sessionPct = 100;
      u.sessionResetsAt = resetsAt;
      turn.emitUsage(t);
      throw new RpcError(
        RPC.quotaExceeded,
        step.message ?? `You've hit your usage limit. Upgrade or try again at ${clock(resetsAt)}.`,
        { poolId: agent.persona.provider, meterId: 'session', resetsAt: new Date(resetsAt).toISOString() },
      );
    }
    case 'quota': {
      throw new RpcError(
        RPC.quotaExceeded,
        step.message ?? 'Quota exceeded: insufficient_quota. Check your plan and billing details.',
        { poolId: 'api-key', meterId: 'monthly-spend' },
      );
    }
  }
}

/** Without a hub MCP server in session/new the call fails visibly instead of pretending. */
async function hubOffline(turn: Turn, step: Extract<Step, { type: 'hub' }>, t: Target) {
  await turn.tool(
    t,
    { kind: 'other', title: step.title ?? `${step.tool}()`, rawInput: step.args },
    { kind: 'mcp', tool: step.tool },
    async () => ({
      ok: false,
      content: [textBlock(step.offline ?? 'The hub MCP server is not connected to this session.')],
    }),
  );
}
