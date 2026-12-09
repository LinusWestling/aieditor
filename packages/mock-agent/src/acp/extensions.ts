/**
 * Step handlers beyond plain tool calls: failures (crash, expired login, rate limit, usage limit,
 * quota) and hub calls. Kept apart from the runner so the turn logic stays protocol-only.
 */
import { RPC, RpcError } from '../jsonrpc.ts';
import type { Step } from '../scenarios.ts';
import type { MockAcpAgent } from './agent.ts';
import { fillArgs, findHubSpec, type McpCallResult, McpClient } from './hubClient.ts';
import type { RunnerHost, Target, Turn } from './runner.ts';
import { saveRecord } from './session.ts';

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
      await hub(agent, turn, step, t);
      return true;
    }
    if (step.type === 'question') {
      turn.send(t, {
        sessionUpdate: 'agent_message_chunk',
        content: {
          type: 'text',
          text: `${step.question}\n${step.options.map((o, i) => `${i + 1}. ${o}`).join('\n')}\nGoing with: ${step.options[0] ?? ''}\n`,
        },
      });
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
      // `once`: the app's retry after signing in gets through.
      if (step.once && t.rec.authFailed) return;
      t.rec.authFailed = true;
      saveRecord(agent.dir, t.rec);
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

/* ---------------- hub (MCP client of the daemon's hub server) ---------------- */

const clients = new Map<string, McpClient>();
const savedResults = new Map<string, Record<string, unknown>>();

function clientFor(agent: MockAcpAgent, t: Target): McpClient | null {
  const spec = findHubSpec(t.rec.mcpServers);
  if (!spec) return null;
  let c = clients.get(t.rec.id);
  if (!c) {
    const info = agent.persona.agentInfo;
    c = new McpClient(spec, t.rec.cwd, { name: info.name, version: info.version });
    clients.set(t.rec.id, c);
  }
  return c;
}

/** Close every hub connection (agent shutdown, tests). */
export function closeHubClients(): void {
  for (const c of clients.values()) c.close();
  clients.clear();
  savedResults.clear();
}

/** One scenario hub step = one tool call, plus the follow-up `wait` calls when `follow` is set. */
async function hub(agent: MockAcpAgent, turn: Turn, step: Extract<Step, { type: 'hub' }>, t: Target) {
  const client = clientFor(agent, t);
  if (!client) return hubOffline(turn, step, t);
  const saved = savedResults.get(t.rec.id) ?? {};
  savedResults.set(t.rec.id, saved);
  let tool = step.tool;
  let args = fillArgs(step.args, saved) as Record<string, unknown>;
  let title = step.title ?? tool;
  let last: McpCallResult | undefined;
  for (let round = 0; round < 40; round++) {
    let result: McpCallResult | undefined;
    const ok = await turn.tool(
      t,
      { kind: 'other', title, rawInput: args },
      { kind: 'mcp', tool },
      async () => {
        result = await turn.race(client.call(tool, args));
        return {
          ok: !result.isError,
          content: [textBlock(result.text || JSON.stringify(result.data))],
          ...(result.data === undefined ? {} : { rawOutput: result.data }),
        };
      },
    );
    if (!result) break;
    last = result;
    if (!ok || !step.follow) break;
    const d = (result.data ?? {}) as { status?: string; request_id?: string; timed_out?: boolean };
    if ((d.status === 'pending' || d.status === 'queued') && d.request_id) {
      tool = 'wait';
      args = { request_id: d.request_id };
      title = 'wait for approval';
      continue;
    }
    if (tool === 'wait' && 'session_id' in args && d.timed_out) continue;
    break;
  }
  if (step.save && last?.data !== undefined) saved[step.save] = withOthers(last.data);
  const branch = hubBranch(step, last);
  if (branch) await turn.runSteps(branch, t);
}

/** The `then` / `denied` steps for this outcome, with `{{result.…}}` filled in. */
export function hubBranch(
  step: Extract<Step, { type: 'hub' }>,
  last: McpCallResult | undefined,
): Step[] | null {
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

/** list_sessions results also get `others` (everyone but the caller) for templates. */
function withOthers(data: unknown): unknown {
  const d = data as { sessions?: { you?: boolean }[] };
  if (!Array.isArray(d?.sessions)) return data;
  return { ...d, others: d.sessions.filter((s) => !s.you) };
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
