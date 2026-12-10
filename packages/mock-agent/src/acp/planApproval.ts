/** Plan mode end over ACP: the plan, then "Ready to code?" as a switch_mode permission. */
import { nativeModeFor } from '../personas.ts';
import { describeStep, isMutating } from '../scenario/policy.ts';
import type { PlanEntryStep, Step } from '../scenarios.ts';
import type { Turn } from './runner.ts';
import { Cancelled, type Target, textBlock } from './turnTypes.ts';

/**
 * Propose the plan for the `held` steps (the scenario's own `plan` entries when it had one, sent
 * already when `planSent`). True when the user approved; the mode has then been switched.
 */
export async function planApproval(
  turn: Turn,
  t: Target,
  held: Step[],
  planned: PlanEntryStep[] | null,
  planSent: boolean,
): Promise<boolean> {
  const entries =
    planned ??
    held.filter(isMutating).map((s) => ({
      content: describeStep(s),
      status: 'pending' as const,
      priority: 'medium' as const,
    }));
  if (!planSent)
    turn.send(t, {
      sessionUpdate: 'plan',
      entries: entries.map((e) => ({
        content: e.content,
        priority: e.priority ?? 'medium',
        status: e.status ?? 'pending',
      })),
    });
  await turn.stream(
    t,
    'agent_message_chunk',
    '\n\nHere is the plan. Nothing has been changed yet.',
    turn.signal,
  );
  const p = turn.persona;
  const accept = nativeModeFor(p, 'accept-edits') ?? p.defaultModeId;
  const askMode = nativeModeFor(p, 'ask');
  const options = [
    { optionId: accept, name: 'Yes, and auto-accept edits', kind: 'allow_always' },
    ...(askMode ? [{ optionId: askMode, name: 'Yes, and manually approve edits', kind: 'allow_once' }] : []),
    { optionId: 'plan', name: 'No, keep planning', kind: 'reject_once' },
  ];
  const toolCallId = turn.host.nextId('call');
  const call = {
    kind: 'switch_mode',
    title: 'Ready to code?',
    rawInput: { plan: entries.map((e) => e.content) },
  };
  turn.send(t, { sessionUpdate: 'tool_call', toolCallId, status: 'pending', ...call });
  const res = await turn.race(
    turn.host.request<{ outcome: { outcome: string; optionId?: string } }>('session/request_permission', {
      sessionId: t.sessionId,
      toolCall: { toolCallId, status: 'pending', ...call },
      options,
    }),
  );
  if (res?.outcome?.outcome !== 'selected') throw new Cancelled();
  const chosen = options.find((o) => o.optionId === res.outcome.optionId);
  if (!chosen || chosen.kind === 'reject_once') {
    turn.send(t, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: 'failed',
      content: [textBlock('Kept planning.')],
    });
    await turn.stream(
      t,
      'agent_message_chunk',
      '\n\nStaying in plan mode. Tell me what to change.',
      turn.signal,
    );
    return false;
  }
  turn.send(t, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
  turn.host.setMode(turn.root, chosen.optionId);
  return true;
}
