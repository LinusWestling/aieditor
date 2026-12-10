/**
 * Runs one prompt turn: walks a scenario's steps and speaks ACP v1 to the client
 * (session/update, session/request_permission). Text streams in chunks; tool calls
 * (`toolCall.ts`, `toolSteps.ts`), sub-agents (`subagent.ts`) and plan approval
 * (`planApproval.ts`) are their own modules. The turn owns cancellation, dispatch and plan holding.
 */

import type { Persona } from '../personas.ts';
import { isMutating } from '../scenario/policy.ts';
import { applyUsageStep } from '../scenario/usage.ts';
import type { PlanEntryStep, Step } from '../scenarios.ts';
import { planApproval } from './planApproval.ts';
import type { SessionRecord } from './session.ts';
import { subagentStep } from './subagent.ts';
import { deleteStep, editStep, executeStep, fetchStep, readStep, searchStep } from './toolSteps.ts';
import { Cancelled, type RunnerHost, type Target, type Update } from './turnTypes.ts';
import { usageFor } from './usage.ts';

export class Turn {
  readonly host: RunnerHost;
  readonly root: SessionRecord;
  readonly signal: AbortSignal;
  /** Steps skipped because the session is in plan mode, to run after plan approval. */
  #deferred: Step[] = [];
  #planned: PlanEntryStep[] | null = null;
  #planSent = false;
  stepsRun = 0;

  constructor(host: RunnerHost, root: SessionRecord, signal: AbortSignal) {
    this.host = host;
    this.root = root;
    this.signal = signal;
  }

  get persona(): Persona {
    return this.host.persona;
  }

  async sleep(ms: number, signal = this.signal): Promise<void> {
    if (signal.aborted) throw new Cancelled();
    const t = ms * this.host.speed;
    if (t <= 0) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, t);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Cancelled());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Race a promise against cancellation of the turn. */
  async race<T>(p: Promise<T>, signal = this.signal): Promise<T> {
    if (signal.aborted) throw new Cancelled();
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new Cancelled());
      signal.addEventListener('abort', onAbort, { once: true });
      p.then(
        (v) => {
          signal.removeEventListener('abort', onAbort);
          resolve(v);
        },
        (e) => {
          signal.removeEventListener('abort', onAbort);
          reject(e);
        },
      );
    });
  }

  send(t: Target, update: Update): void {
    if (t.silent) return;
    this.host.send(
      t.sessionId,
      t.meta ? { ...update, _meta: { ...(update._meta as object), ...t.meta } } : update,
    );
  }

  rootTarget(): Target {
    return { sessionId: this.root.id, rec: this.root };
  }

  /** Run all steps; then, in plan mode, propose the plan and ask to switch modes. */
  async run(steps: Step[]): Promise<void> {
    const t = this.rootTarget();
    await this.runSteps(steps, t);
    if (this.#deferred.length === 0) return;
    if (!(await planApproval(this, t, this.#deferred, this.#planned, this.#planSent))) return;
    const held = this.#deferred;
    this.#deferred = [];
    await this.runSteps(held, t);
  }

  async runSteps(steps: Step[], t: Target, signal = this.signal): Promise<void> {
    for (const step of steps) {
      if (signal.aborted) throw new Cancelled();
      if (this.#skipForPlan(step, t)) continue;
      this.stepsRun++;
      await this.runStep(step, t, signal);
    }
  }

  #skipForPlan(step: Step, t: Target): boolean {
    if (t.rec !== this.root || this.host.semantic(this.root) !== 'plan') return false;
    if (step.type === 'plan') {
      this.#planned = step.entries;
      this.#planSent = true;
      return false;
    }
    // Once something is held, everything after it waits too: later text describes its results.
    const hold = this.#deferred.length > 0 || isMutating(step);
    if (hold) this.#deferred.push(step);
    return hold;
  }

  async runStep(step: Step, t: Target, signal = this.signal): Promise<void> {
    switch (step.type) {
      case 'text':
        return this.stream(t, 'agent_message_chunk', step.text, signal);
      case 'thought':
        return this.stream(t, 'agent_thought_chunk', step.text, signal);
      case 'pause':
        return this.sleep(step.ms, signal);
      case 'plan':
        this.send(t, {
          sessionUpdate: 'plan',
          entries: step.entries.map((e) => ({
            content: e.content,
            priority: e.priority ?? 'medium',
            status: e.status ?? 'pending',
          })),
        });
        return this.sleep(150, signal);
      case 'read':
        return readStep(this, step, t, signal);
      case 'search':
        return searchStep(this, step, t, signal);
      case 'edit':
        return editStep(this, step, t, signal);
      case 'delete':
        return deleteStep(this, step, t, signal);
      case 'execute':
        return executeStep(this, step, t, signal);
      case 'fetch':
        return fetchStep(this, step, t, signal);
      case 'subagent':
        return subagentStep(this, step, t, signal);
      case 'usage':
        applyUsageStep(t.rec.usage, step);
        return this.emitUsage(t);
      default:
        if (this.host.extra && (await this.host.extra(this, step, t))) return;
        this.send(t, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: `\n[mock: step "${step.type}" is not available in this build]\n` },
        });
    }
  }

  async stream(t: Target, kind: string, text: string, signal: AbortSignal): Promise<void> {
    const parts = text.match(/\S+\s*|\s+/g) ?? [];
    for (let i = 0; i < parts.length; i += 3) {
      this.send(t, { sessionUpdate: kind, content: { type: 'text', text: parts.slice(i, i + 3).join('') } });
      await this.sleep(45, signal);
    }
  }

  emitUsage(t: Target): void {
    const upd = usageFor(this.persona, t.rec);
    if (upd) this.send(t, upd);
  }
}
