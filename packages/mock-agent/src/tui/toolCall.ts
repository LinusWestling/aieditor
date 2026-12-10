/**
 * One Claude tool call: PreToolUse → (permission) → run → PostToolUse, with transcript records.
 * The permission question is answered by the PreToolUse hook, the mode, settings or a remembered
 * "don't ask again"; otherwise the terminal dialog races the PermissionRequest hook.
 */
import type { Action } from '../personas.ts';
import { type DialogSpec, permissionDialog } from './dialog.ts';
import { allowedBySettings } from './hooks.ts';
import { Interrupted, MODEL, type SubagentCtx, type TuiHost, toolUseId } from './host.ts';
import { sgr } from './screen.ts';

export interface ToolResult {
  ok: boolean;
  text: string;
  structured?: unknown;
}

export type PermissionAnswer = 'allow' | 'always' | 'deny' | 'abort' | 'hook-allow' | 'hook-deny';

export class ToolCalls {
  readonly #host: TuiHost;
  /** "Don't ask again" answers for this session, by tool and command head. */
  #remembered = new Set<string>();

  constructor(host: TuiHost) {
    this.#host = host;
  }

  async run(
    name: string,
    input: Record<string, unknown>,
    label: string,
    action: Action,
    signal: AbortSignal,
    agent: SubagentCtx | undefined,
    body: () => Promise<ToolResult>,
  ): Promise<ToolResult | null> {
    const h = this.#host;
    const indent = agent ? '    ' : '';
    const id = toolUseId();
    const t = agent?.t ?? h.transcript;
    const who = agent ? { agent_id: agent.id, agent_type: agent.type } : {};
    t.toolUse(id, name, input, MODEL.id);
    const display = `${sgr.bold(name)}(${label})`;
    const pre = await h.hooks.fire(
      'PreToolUse',
      { ...h.common(), ...who, tool_name: name, tool_input: input, tool_use_id: id },
      { target: name },
    );
    const decision = pre
      .map(
        (r) =>
          r.output?.hookSpecificOutput as
            | { permissionDecision?: string; permissionDecisionReason?: string }
            | undefined,
      )
      .find((o) => o?.permissionDecision);
    let source: 'config' | 'hook' | 'user' = 'config';
    let allowed: boolean;
    if (decision?.permissionDecision === 'deny') allowed = false;
    else if (decision?.permissionDecision === 'allow') allowed = true;
    else {
      const key = `${name}:${action.kind === 'execute' ? (action.command ?? '').split(/\s/)[0] : ''}`;
      const auto =
        decision?.permissionDecision !== 'ask' &&
        (h.mode === 'bypassPermissions' ||
          h.persona.autoAllows(this.#semantic(), action) ||
          allowedBySettings(
            h.settings,
            name,
            typeof input.command === 'string' ? input.command : undefined,
          ) ||
          this.#remembered.has(key));
      if (auto) allowed = true;
      else {
        const answer = await this.permission(
          name,
          input,
          permissionDialog(name, input, action, h.cwd),
          signal,
          false,
          agent,
        );
        if (answer === 'always') this.#remembered.add(key);
        if (answer === 'abort') {
          t.toolResult(id, "The user doesn't want to proceed with this tool use.", null, {
            decision: 'reject',
            source: 'user',
          });
          h.print(`${indent}${sgr.red('⏺')} ${display}`, `${indent}  ⎿  ${sgr.red('User rejected')}`, '');
          throw new Interrupted();
        }
        source = answer === 'hook-allow' || answer === 'hook-deny' ? 'hook' : 'user';
        allowed = answer === 'allow' || answer === 'always' || answer === 'hook-allow';
      }
    }
    if (!allowed) {
      const why = decision?.permissionDecisionReason ?? 'Denied by hook';
      t.toolResult(id, why, null, { decision: 'reject', source: 'hook' });
      h.print(`${indent}${sgr.red('⏺')} ${display}`, `${indent}  ⎿  ${sgr.red(why)}`, '');
      await h.hooks.fire(
        'PostToolUseFailure',
        {
          ...h.common(),
          ...who,
          tool_name: name,
          tool_input: input,
          tool_use_id: id,
          error: why,
          is_interrupt: false,
        },
        { target: name },
      );
      return null;
    }
    const started = Date.now();
    h.spin(`${name}…`);
    const res = await body();
    const lines = res.text.split('\n');
    h.print(
      `${indent}${res.ok ? sgr.green('⏺') : sgr.red('⏺')} ${display}`,
      ...lines.map((l, i) => `${indent}  ${i === 0 ? '⎿  ' : '   '}${res.ok ? l : sgr.red(l)}`),
      '',
    );
    t.toolResult(id, res.text, res.structured ?? null, { decision: 'accept', source });
    const event = res.ok ? 'PostToolUse' : 'PostToolUseFailure';
    await h.hooks.fire(
      event,
      {
        ...h.common(),
        ...who,
        tool_name: name,
        tool_input: input,
        tool_use_id: id,
        ...(res.ok
          ? { tool_response: res.structured ?? { output: res.text } }
          : { error: res.text, is_interrupt: false }),
        duration_ms: Date.now() - started,
      },
      { target: name },
    );
    return res;
  }

  #semantic() {
    return this.#host.persona.modes.find((m) => m.id === this.#host.mode)?.semantic ?? 'ask';
  }

  /**
   * The terminal dialog and the PermissionRequest hook race; the first answer wins. A terminal
   * No/Esc cancels the hook request; a terminal Yes leaves it running and ignores its late answer.
   * With `plan` the dialog is ExitPlanMode's: option 0 is "always" (auto-accept), 1 "allow".
   */
  async permission(
    name: string,
    input: Record<string, unknown>,
    dialog: DialogSpec,
    signal: AbortSignal,
    plan = false,
    agent?: { id: string; type: string },
  ): Promise<PermissionAnswer> {
    const h = this.#host;
    const hookAbort = new AbortController();
    const who = agent ? { agent_id: agent.id, agent_type: agent.type } : {};
    const isMcp = name.startsWith('mcp__');
    const hook = h.hooks
      .fire(
        'PermissionRequest',
        {
          ...h.common(),
          ...who,
          tool_name: name,
          tool_input: input,
          permission_suggestions: [
            { type: 'addRules', rules: [{ toolName: name }], behavior: 'allow', destination: 'session' },
          ],
          ...(isMcp ? { mcp_server: { name: name.split('__')[1], source: 'dynamic' } } : {}),
        },
        { target: name, signal: hookAbort.signal },
      )
      .then((rs) => {
        for (const r of rs) {
          const d = (
            r.output?.hookSpecificOutput as { decision?: { behavior?: string; message?: string } } | undefined
          )?.decision;
          if (d?.behavior === 'allow') return 'hook-allow' as const;
          if (d?.behavior === 'deny') return 'hook-deny' as const;
        }
        return null;
      });
    const notify = setTimeout(
      () =>
        void h.hooks.fire(
          'Notification',
          {
            ...h.common(),
            message: `Claude needs your permission to use ${name}`,
            notification_type: 'permission_prompt',
          },
          { target: 'permission_prompt' },
        ),
      h.ms(6000),
    );
    let dialogDone = false;
    const terminal = h.ask(dialog).then((choice) => {
      dialogDone = true;
      return choice;
    });
    const onAbort = () => h.cancelDialog();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const winner = await Promise.race([
        terminal.then((c) => ({ from: 'terminal' as const, c })),
        hook.then((r) => (r ? { from: 'hook' as const, h: r } : new Promise<never>(() => {}))),
      ]);
      if (winner.from === 'hook') {
        if (!dialogDone) h.dropDialog();
        h.print(
          sgr.dim(`  ⎿  ${winner.h === 'hook-allow' ? 'Allowed' : 'Denied'} by PermissionRequest hook`),
        );
        if (plan) return winner.h === 'hook-allow' ? 'always' : 'deny';
        return winner.h;
      }
      if (signal.aborted) throw new Interrupted();
      const c = winner.c;
      if (c === 0) return plan ? 'always' : 'allow';
      if (c === 1) return plan ? 'allow' : 'always';
      hookAbort.abort();
      if (plan) return 'deny';
      return 'abort';
    } finally {
      clearTimeout(notify);
      signal.removeEventListener('abort', onAbort);
      h.render();
    }
  }
}
