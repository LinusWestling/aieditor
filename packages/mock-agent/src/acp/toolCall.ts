/**
 * One ACP tool call: `tool_call` pending → permission (when the mode and persona ask) →
 * in_progress → completed / failed, with the user's allow/reject-always answers remembered.
 */
import type { Action } from '../personas.ts';
import type { Turn } from './runner.ts';
import { Cancelled, type Target, textBlock } from './turnTypes.ts';

export interface ToolCallSpec {
  kind: string;
  title: string;
  rawInput?: unknown;
  locations?: { path: string; line?: number }[];
  content?: unknown[];
}

export interface ToolOutcome {
  ok: boolean;
  content?: unknown[];
  rawOutput?: unknown;
}

/** Emit a tool_call, ask if needed, then let `body` do the work. */
export async function toolCall(
  turn: Turn,
  t: Target,
  call: ToolCallSpec,
  action: Action,
  body: (id: string) => Promise<ToolOutcome>,
  signal = turn.signal,
): Promise<boolean> {
  const toolCallId = turn.host.nextId('call');
  turn.send(t, { sessionUpdate: 'tool_call', toolCallId, status: 'pending', ...call });
  await turn.sleep(120, signal);
  const answer = await askPermission(turn, t, toolCallId, call, action, signal);
  if (answer === 'reject') {
    turn.send(t, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: 'failed',
      content: [textBlock('Rejected by the user.')],
    });
    return false;
  }
  turn.send(t, { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress' });
  let res: ToolOutcome;
  try {
    res = await body(toolCallId);
  } catch (e) {
    if (e instanceof Cancelled) {
      turn.send(t, {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        status: 'failed',
        content: [textBlock('Cancelled.')],
      });
      throw e;
    }
    res = { ok: false, content: [textBlock(e instanceof Error ? e.message : String(e))] };
  }
  turn.send(t, {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    status: res.ok ? 'completed' : 'failed',
    ...(res.content ? { content: res.content } : {}),
    ...(res.rawOutput === undefined ? {} : { rawOutput: res.rawOutput }),
  });
  return res.ok;
}

/** Ask the client unless the mode and persona allow the action. */
async function askPermission(
  turn: Turn,
  t: Target,
  toolCallId: string,
  call: ToolCallSpec,
  action: Action,
  signal: AbortSignal,
): Promise<'allow' | 'reject'> {
  const sem = turn.host.semantic(turn.root);
  if (turn.persona.autoAllows(sem, action)) return 'allow';
  if (t.silent) return 'allow';
  const key = actionKey(action);
  const remembered = turn.root.remembered[key];
  if (remembered) return remembered;
  const l = turn.persona.permission;
  const options = [
    { optionId: 'allow-once', name: l.allowOnce, kind: 'allow_once' },
    { optionId: 'allow-always', name: l.allowAlways, kind: 'allow_always' },
    { optionId: 'reject-once', name: l.rejectOnce, kind: 'reject_once' },
    ...(l.rejectAlways ? [{ optionId: 'reject-always', name: l.rejectAlways, kind: 'reject_always' }] : []),
  ];
  const res = await turn.race(
    turn.host.request<{ outcome: { outcome: string; optionId?: string } }>('session/request_permission', {
      sessionId: t.sessionId,
      toolCall: { toolCallId, status: 'pending', ...call },
      options,
      ...(t.meta ? { _meta: t.meta } : {}),
    }),
    signal,
  );
  if (res?.outcome?.outcome !== 'selected') throw new Cancelled();
  const opt = options.find((o) => o.optionId === res.outcome.optionId);
  if (!opt) throw new Error(`unknown permission option "${res.outcome.optionId}"`);
  if (opt.kind === 'allow_always') turn.root.remembered[key] = 'allow';
  if (opt.kind === 'reject_always') turn.root.remembered[key] = 'reject';
  return opt.kind.startsWith('allow') ? 'allow' : 'reject';
}

function actionKey(a: Action): string {
  const head = a.command?.trim().split(/\s+/).slice(0, 2).join(' ') ?? '';
  return `${a.kind}:${head}:${a.tool ?? ''}:${a.network ? 'net' : ''}:${a.outsideRepo ? 'out' : ''}`;
}
