/**
 * Sub-agent lifetime per persona: a nested child session the client can cancel (`subagent_update`
 * running → idle), Claude-marked calls on the parent stream, unmarked calls, or one opaque tool call.
 */
import type { Step } from '../scenarios.ts';
import type { Turn } from './runner.ts';
import type { SessionRecord } from './session.ts';
import { toolCall } from './toolCall.ts';
import { Cancelled, type Target, textBlock } from './turnTypes.ts';

type SubagentStep = Extract<Step, { type: 'subagent' }>;

export async function subagentStep(
  turn: Turn,
  step: SubagentStep,
  t: Target,
  signal: AbortSignal,
): Promise<void> {
  const p = turn.persona;
  if (p.nestedSubagents && turn.host.clientSubagents) return nestedChild(turn, step, t, signal);
  const result = step.result ?? 'Done.';
  if (p.nestedSubagents) {
    // No `subagents` capability: child calls arrive as plain tool calls on the parent stream;
    // Claude marks them with _meta.claudeCode.parentToolUseId.
    const toolCallId = turn.host.nextId('call');
    turn.send(t, {
      sessionUpdate: 'tool_call',
      toolCallId,
      title: p.provider === 'claude' ? `Task: ${step.title}` : `spawn_agent: ${step.title}`,
      kind: 'other',
      status: 'in_progress',
    });
    const meta = p.provider === 'claude' ? { claudeCode: { parentToolUseId: toolCallId } } : undefined;
    await turn.runSteps(step.steps, { ...t, ...(meta ? { meta } : {}) }, signal);
    turn.send(t, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: 'completed',
      content: [textBlock(result)],
    });
    return;
  }
  if (p.flatSubagents === 'unmarked') {
    // Antigravity: child tool calls land on the parent stream, unmarked (#2079).
    await turn.runSteps(step.steps, t, signal);
    return;
  }
  // Gemini CLI invoke_agent / Kimi Agent: one tool call with only the final result.
  await toolCall(
    turn,
    t,
    {
      kind: 'other',
      title: `${p.flatSubagentTool}: ${step.title}`,
      rawInput: { task: step.description ?? step.title },
    },
    { kind: 'agent' },
    async () => {
      await turn.runSteps(step.steps, { ...t, silent: true }, signal);
      return { ok: true, content: [textBlock(result)] };
    },
    signal,
  );
}

/** A child session registered with the agent for its lifetime, cancellable on its own. */
async function nestedChild(turn: Turn, step: SubagentStep, t: Target, signal: AbortSignal): Promise<void> {
  const p = turn.persona;
  const result = step.result ?? 'Done.';
  const childId = turn.host.nextId(`${t.sessionId}-sub`);
  const child: SessionRecord = {
    ...t.rec,
    id: childId,
    parentId: t.rec.id,
    history: [],
    title: step.title,
  };
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });
  turn.host.registerChild(t.rec, child, () => ctrl.abort());
  turn.send(t, {
    sessionUpdate: 'subagent_update',
    sessionId: childId,
    title: step.title,
    description: step.description ?? null,
    capabilities: { cancel: {} },
    state: { state: 'running' },
    cwd: t.rec.cwd,
  });
  const toolCallId = turn.host.nextId('call');
  turn.send(t, {
    sessionUpdate: 'tool_call',
    toolCallId,
    title: p.provider === 'claude' ? `Task: ${step.title}` : `spawn_agent: ${step.title}`,
    kind: 'other',
    status: 'in_progress',
    rawInput: { description: step.title, prompt: step.description ?? step.title },
    content: [{ type: 'session', sessionId: childId }],
  });
  const ct: Target = { sessionId: childId, rec: child };
  let stopReason = 'end_turn';
  try {
    await turn.runSteps(step.steps, ct, ctrl.signal);
  } catch (e) {
    if (!(e instanceof Cancelled)) throw e;
    stopReason = 'cancelled';
  } finally {
    signal.removeEventListener('abort', onParentAbort);
    turn.host.unregisterChild(t.rec, childId);
  }
  turn.send(t, {
    sessionUpdate: 'subagent_update',
    sessionId: childId,
    state: { state: 'idle', stopReason },
  });
  turn.send(t, {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    status: stopReason === 'end_turn' ? 'completed' : 'failed',
    content: [
      { type: 'session', sessionId: childId },
      textBlock(stopReason === 'end_turn' ? result : 'Cancelled.'),
    ],
  });
  if (signal.aborted) throw new Cancelled();
}
