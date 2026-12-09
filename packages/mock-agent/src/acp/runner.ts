/**
 * Runs one prompt turn: walks a scenario's steps and speaks ACP v1 to the client
 * (session/update, session/request_permission). Text streams in chunks, tool calls go
 * pending → in_progress → completed/failed, edits really change files in cwd, commands are
 * never run (their output is scripted), and permission prompts follow the active mode.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { REPO_CONFIG_DIR } from '@aieditor/shared';
import { applyEdit, deleteFile, insideCwd, OutsideCwdError, readText } from '../files.ts';
import { type Action, type ModeSemantic, nativeModeFor, type Persona } from '../personas.ts';
import type { PlanEntryStep, Step } from '../scenarios.ts';
import type { SessionRecord } from './session.ts';
import { usageUpdate } from './usage.ts';

export type Update = Record<string, unknown>;

export interface RunnerHost {
  persona: Persona;
  speed: number;
  clientSubagents: boolean;
  send(sessionId: string, update: Update): void;
  request<T>(method: string, params: unknown): Promise<T>;
  semantic(rec: SessionRecord): ModeSemantic;
  setMode(rec: SessionRecord, modeId: string): void;
  nextId(prefix: string): string;
  registerChild(parent: SessionRecord, child: SessionRecord, cancel: () => void): void;
  unregisterChild(parent: SessionRecord, childId: string): void;
  /** Drop-2 extension point: hub calls, failures. Returns false when it did not handle the step. */
  extra?(turn: Turn, step: Step, target: Target): Promise<boolean>;
}

/** Where updates go: the root session, a nested child, or the parent stream with a marker. */
export interface Target {
  sessionId: string;
  rec: SessionRecord;
  meta?: Record<string, unknown>;
  /** Flat sub-agent: apply effects but send nothing (Gemini/Kimi hide the child). */
  silent?: boolean;
}

export class Cancelled extends Error {}

const textBlock = (text: string) => ({ type: 'content', content: { type: 'text', text } });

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
    if (this.#deferred.length > 0) await this.#planApproval(t);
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
        return this.#stream(t, 'agent_message_chunk', step.text, signal);
      case 'thought':
        return this.#stream(t, 'agent_thought_chunk', step.text, signal);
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
        return this.#read(step, t, signal);
      case 'search':
        return this.#search(step, t, signal);
      case 'edit':
        return this.#edit(step, t, signal);
      case 'delete':
        return this.#delete(step, t, signal);
      case 'execute':
        return this.#execute(step, t, signal);
      case 'fetch':
        return this.#fetch(step, t, signal);
      case 'subagent':
        return this.#subagent(step, t, signal);
      case 'usage':
        return this.#usage(step, t);
      default:
        if (this.host.extra && (await this.host.extra(this, step, t))) return;
        this.send(t, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: `\n[mock: step "${step.type}" is not available in this build]\n` },
        });
    }
  }

  async #stream(t: Target, kind: string, text: string, signal: AbortSignal): Promise<void> {
    const parts = text.match(/\S+\s*|\s+/g) ?? [];
    for (let i = 0; i < parts.length; i += 3) {
      this.send(t, { sessionUpdate: kind, content: { type: 'text', text: parts.slice(i, i + 3).join('') } });
      await this.sleep(45, signal);
    }
  }

  /** Emit a tool_call, ask if needed, then let `body` do the work. */
  async tool(
    t: Target,
    call: {
      kind: string;
      title: string;
      rawInput?: unknown;
      locations?: { path: string; line?: number }[];
      content?: unknown[];
    },
    action: Action,
    body: (id: string) => Promise<{ ok: boolean; content?: unknown[]; rawOutput?: unknown }>,
    signal = this.signal,
  ): Promise<boolean> {
    const toolCallId = this.host.nextId('call');
    this.send(t, { sessionUpdate: 'tool_call', toolCallId, status: 'pending', ...call });
    await this.sleep(120, signal);
    const answer = await this.ask(t, toolCallId, call, action, signal);
    if (answer === 'reject') {
      this.send(t, {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        status: 'failed',
        content: [textBlock('Rejected by the user.')],
      });
      return false;
    }
    this.send(t, { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress' });
    let res: { ok: boolean; content?: unknown[]; rawOutput?: unknown };
    try {
      res = await body(toolCallId);
    } catch (e) {
      if (e instanceof Cancelled) {
        this.send(t, {
          sessionUpdate: 'tool_call_update',
          toolCallId,
          status: 'failed',
          content: [textBlock('Cancelled.')],
        });
        throw e;
      }
      res = { ok: false, content: [textBlock(e instanceof Error ? e.message : String(e))] };
    }
    this.send(t, {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      status: res.ok ? 'completed' : 'failed',
      ...(res.content ? { content: res.content } : {}),
      ...(res.rawOutput === undefined ? {} : { rawOutput: res.rawOutput }),
    });
    return res.ok;
  }

  /** Ask the client unless the mode and persona allow the action. */
  async ask(
    t: Target,
    toolCallId: string,
    call: { kind: string; title: string; rawInput?: unknown; locations?: unknown; content?: unknown },
    action: Action,
    signal = this.signal,
  ): Promise<'allow' | 'reject'> {
    const sem = this.host.semantic(this.root);
    if (this.persona.autoAllows(sem, action)) return 'allow';
    if (t.silent) return 'allow';
    const key = actionKey(action);
    const remembered = this.root.remembered[key];
    if (remembered) return remembered;
    const l = this.persona.permission;
    const options = [
      { optionId: 'allow-once', name: l.allowOnce, kind: 'allow_once' },
      { optionId: 'allow-always', name: l.allowAlways, kind: 'allow_always' },
      { optionId: 'reject-once', name: l.rejectOnce, kind: 'reject_once' },
      ...(l.rejectAlways ? [{ optionId: 'reject-always', name: l.rejectAlways, kind: 'reject_always' }] : []),
    ];
    const res = await this.race(
      this.host.request<{ outcome: { outcome: string; optionId?: string } }>('session/request_permission', {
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
    if (opt.kind === 'allow_always') this.root.remembered[key] = 'allow';
    if (opt.kind === 'reject_always') this.root.remembered[key] = 'reject';
    return opt.kind.startsWith('allow') ? 'allow' : 'reject';
  }

  #abs(t: Target, rel: string): string {
    return path.join(t.rec.cwd, rel);
  }

  async #read(step: Extract<Step, { type: 'read' }>, t: Target, signal: AbortSignal): Promise<void> {
    const outside = step.outsideRepo || path.isAbsolute(step.path) || step.path.startsWith('..');
    await this.tool(
      t,
      {
        kind: 'read',
        title: `Read ${step.path}`,
        rawInput: { file_path: outside ? step.path : this.#abs(t, step.path) },
        locations: [{ path: outside ? step.path : this.#abs(t, step.path), line: 1 }],
      },
      { kind: 'read', outsideRepo: outside },
      async () => {
        await this.sleep(250, signal);
        if (outside) return { ok: true, content: [textBlock(`(outside the checkout: ${step.path})`)] };
        const text = readText(t.rec.cwd, step.path);
        if (text === null) return { ok: false, content: [textBlock(`File not found: ${step.path}`)] };
        const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
        return { ok: true, content: [textBlock(`${lines} lines`)], rawOutput: { lines } };
      },
      signal,
    );
  }

  async #search(step: Extract<Step, { type: 'search' }>, t: Target, signal: AbortSignal): Promise<void> {
    await this.tool(
      t,
      { kind: 'search', title: step.title ?? `grep "${step.query}"`, rawInput: { pattern: step.query } },
      { kind: 'search' },
      async () => {
        await this.sleep(300, signal);
        const hits = grep(t.rec.cwd, step.query);
        const files = [...new Set(hits.map((h) => h.path))];
        const summary =
          step.result ?? `${hits.length} match${hits.length === 1 ? '' : 'es'} in ${files.length} files`;
        return {
          ok: true,
          content: [
            textBlock([summary, ...hits.slice(0, 8).map((h) => `${h.path}:${h.line}: ${h.text}`)].join('\n')),
          ],
          rawOutput: { matches: hits.slice(0, 50) },
        };
      },
      signal,
    );
  }

  async #edit(step: Extract<Step, { type: 'edit' }>, t: Target, signal: AbortSignal): Promise<void> {
    let outside = false;
    try {
      insideCwd(t.rec.cwd, step.path);
    } catch (e) {
      if (!(e instanceof OutsideCwdError)) throw e;
      outside = true;
    }
    const abs = outside ? step.path : this.#abs(t, step.path);
    await this.tool(
      t,
      {
        kind: 'edit',
        title: step.title ?? `Edit ${step.path}`,
        rawInput: {
          file_path: abs,
          old_string: step.find ?? '',
          new_string: step.replace ?? step.content ?? '',
        },
        locations: [{ path: abs }],
      },
      { kind: 'edit', outsideRepo: outside },
      async () => {
        await this.sleep(200, signal);
        if (outside)
          return { ok: false, content: [textBlock(`Refused: ${step.path} is outside the checkout.`)] };
        const r = applyEdit(t.rec.cwd, step.path, step);
        return {
          ok: true,
          content: [{ type: 'diff', path: r.abs, oldText: r.oldText, newText: r.newText }],
          rawOutput: { additions: r.additions, deletions: r.deletions, line: r.firstLine },
        };
      },
      signal,
    );
  }

  async #delete(step: Extract<Step, { type: 'delete' }>, t: Target, signal: AbortSignal): Promise<void> {
    const abs = this.#abs(t, step.path);
    await this.tool(
      t,
      {
        kind: 'delete',
        title: `Delete ${step.path}`,
        rawInput: { file_path: abs },
        locations: [{ path: abs }],
      },
      { kind: 'delete' },
      async () => {
        const r = deleteFile(t.rec.cwd, step.path);
        return {
          ok: r.oldText !== null,
          content:
            r.oldText === null
              ? [textBlock('File not found')]
              : [{ type: 'diff', path: abs, oldText: r.oldText, newText: '' }],
        };
      },
      signal,
    );
  }

  async #execute(step: Extract<Step, { type: 'execute' }>, t: Target, signal: AbortSignal): Promise<void> {
    const lines = step.output ?? [];
    const total = step.durationMs ?? 800;
    const per = total / Math.max(lines.length, 1);
    await this.tool(
      t,
      {
        kind: 'execute',
        title: step.command,
        rawInput: { command: step.command, cwd: t.rec.cwd },
      },
      { kind: 'execute', command: step.command, network: step.network, outsideRepo: step.outsideRepo },
      async (id) => {
        let acc = '';
        for (const line of lines) {
          await this.sleep(per, signal);
          acc += `${line}\n`;
          // Live output: the whole text so far (ACP content replaces the array).
          this.send(t, { sessionUpdate: 'tool_call_update', toolCallId: id, content: [textBlock(acc)] });
        }
        if (lines.length === 0) await this.sleep(total, signal);
        const exitCode = step.exitCode ?? 0;
        return {
          ok: exitCode === 0,
          content: [textBlock(acc || (exitCode === 0 ? '(no output)' : `exit code ${exitCode}`))],
          rawOutput: { exitCode, stdout: acc, durationMs: total },
        };
      },
      signal,
    );
  }

  async #fetch(step: Extract<Step, { type: 'fetch' }>, t: Target, signal: AbortSignal): Promise<void> {
    await this.tool(
      t,
      { kind: 'fetch', title: step.title ?? step.url, rawInput: { url: step.url } },
      { kind: 'fetch', network: true },
      async () => {
        await this.sleep(600, signal);
        return { ok: true, content: [textBlock(step.result ?? `Fetched ${step.url}`)] };
      },
      signal,
    );
  }

  #usage(step: Extract<Step, { type: 'usage' }>, t: Target): void {
    const u = t.rec.usage;
    const now = Date.now();
    if (step.sessionPct !== undefined) u.sessionPct = step.sessionPct;
    if (step.weeklyPct !== undefined) u.weeklyPct = step.weeklyPct;
    if (step.resetsInMin !== undefined) u.sessionResetsAt = now + step.resetsInMin * 60_000;
    if (step.weeklyResetsInMin !== undefined) u.weeklyResetsAt = now + step.weeklyResetsInMin * 60_000;
    if (step.contextUsed !== undefined) u.contextUsed = step.contextUsed;
    if (step.costUsd !== undefined) u.costUsd = step.costUsd;
    this.emitUsage(t);
  }

  emitUsage(t: Target): void {
    const upd = usageFor(this.persona, t.rec);
    if (upd) this.send(t, upd);
  }

  /** Sub-agents per persona: nested child sessions, one opaque tool call, or unmarked calls. */
  async #subagent(step: Extract<Step, { type: 'subagent' }>, t: Target, signal: AbortSignal): Promise<void> {
    const p = this.persona;
    const result = step.result ?? 'Done.';
    if (p.nestedSubagents && this.host.clientSubagents) {
      const childId = this.host.nextId(`${t.sessionId}-sub`);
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
      this.host.registerChild(t.rec, child, () => ctrl.abort());
      this.send(t, {
        sessionUpdate: 'subagent_update',
        sessionId: childId,
        title: step.title,
        description: step.description ?? null,
        capabilities: { cancel: {} },
        state: { state: 'running' },
        cwd: t.rec.cwd,
      });
      const toolCallId = this.host.nextId('call');
      this.send(t, {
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
        await this.runSteps(step.steps, ct, ctrl.signal);
      } catch (e) {
        if (!(e instanceof Cancelled)) throw e;
        stopReason = 'cancelled';
      } finally {
        signal.removeEventListener('abort', onParentAbort);
        this.host.unregisterChild(t.rec, childId);
      }
      this.send(t, {
        sessionUpdate: 'subagent_update',
        sessionId: childId,
        state: { state: 'idle', stopReason },
      });
      this.send(t, {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        status: stopReason === 'end_turn' ? 'completed' : 'failed',
        content: [
          { type: 'session', sessionId: childId },
          textBlock(stopReason === 'end_turn' ? result : 'Cancelled.'),
        ],
      });
      if (signal.aborted) throw new Cancelled();
      return;
    }
    if (p.nestedSubagents) {
      // No `subagents` capability: child calls arrive as plain tool calls on the parent stream;
      // Claude marks them with _meta.claudeCode.parentToolUseId.
      const toolCallId = this.host.nextId('call');
      this.send(t, {
        sessionUpdate: 'tool_call',
        toolCallId,
        title: p.provider === 'claude' ? `Task: ${step.title}` : `spawn_agent: ${step.title}`,
        kind: 'other',
        status: 'in_progress',
      });
      const meta = p.provider === 'claude' ? { claudeCode: { parentToolUseId: toolCallId } } : undefined;
      await this.runSteps(step.steps, { ...t, ...(meta ? { meta } : {}) }, signal);
      this.send(t, {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        status: 'completed',
        content: [textBlock(result)],
      });
      return;
    }
    if (p.flatSubagents === 'unmarked') {
      // Antigravity: child tool calls land on the parent stream, unmarked (#2079).
      await this.runSteps(step.steps, t, signal);
      return;
    }
    // Gemini CLI invoke_agent / Kimi Agent: one tool call with only the final result.
    await this.tool(
      t,
      {
        kind: 'other',
        title: `${p.flatSubagentTool}: ${step.title}`,
        rawInput: { task: step.description ?? step.title },
      },
      { kind: 'agent' },
      async () => {
        await this.runSteps(step.steps, { ...t, silent: true }, signal);
        return { ok: true, content: [textBlock(result)] };
      },
      signal,
    );
  }

  /** Plan mode end: the plan, then "Ready to code?" as a switch_mode permission. */
  async #planApproval(t: Target): Promise<void> {
    const entries =
      this.#planned ??
      this.#deferred.filter(isMutating).map((s) => ({
        content: describeStep(s),
        status: 'pending' as const,
        priority: 'medium' as const,
      }));
    if (!this.#planSent)
      this.send(t, {
        sessionUpdate: 'plan',
        entries: entries.map((e) => ({
          content: e.content,
          priority: e.priority ?? 'medium',
          status: e.status ?? 'pending',
        })),
      });
    await this.#stream(
      t,
      'agent_message_chunk',
      '\n\nHere is the plan. Nothing has been changed yet.',
      this.signal,
    );
    const p = this.persona;
    const accept = nativeModeFor(p, 'accept-edits') ?? p.defaultModeId;
    const askMode = nativeModeFor(p, 'ask');
    const options = [
      { optionId: accept, name: 'Yes, and auto-accept edits', kind: 'allow_always' },
      ...(askMode
        ? [{ optionId: askMode, name: 'Yes, and manually approve edits', kind: 'allow_once' }]
        : []),
      { optionId: 'plan', name: 'No, keep planning', kind: 'reject_once' },
    ];
    const toolCallId = this.host.nextId('call');
    const call = {
      kind: 'switch_mode',
      title: 'Ready to code?',
      rawInput: { plan: entries.map((e) => e.content) },
    };
    this.send(t, { sessionUpdate: 'tool_call', toolCallId, status: 'pending', ...call });
    const res = await this.race(
      this.host.request<{ outcome: { outcome: string; optionId?: string } }>('session/request_permission', {
        sessionId: t.sessionId,
        toolCall: { toolCallId, status: 'pending', ...call },
        options,
      }),
    );
    if (res?.outcome?.outcome !== 'selected') throw new Cancelled();
    const chosen = options.find((o) => o.optionId === res.outcome.optionId);
    if (!chosen || chosen.kind === 'reject_once') {
      this.send(t, {
        sessionUpdate: 'tool_call_update',
        toolCallId,
        status: 'failed',
        content: [textBlock('Kept planning.')],
      });
      await this.#stream(
        t,
        'agent_message_chunk',
        '\n\nStaying in plan mode. Tell me what to change.',
        this.signal,
      );
      return;
    }
    this.send(t, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
    this.host.setMode(this.root, chosen.optionId);
    const steps = this.#deferred;
    this.#deferred = [];
    await this.runSteps(steps, t);
  }
}

export function usageFor(p: Persona, rec: SessionRecord): Update | null {
  return usageUpdate(p, rec.usage);
}

function actionKey(a: Action): string {
  const head = a.command?.trim().split(/\s+/).slice(0, 2).join(' ') ?? '';
  return `${a.kind}:${head}:${a.tool ?? ''}:${a.network ? 'net' : ''}:${a.outsideRepo ? 'out' : ''}`;
}

/** Steps plan mode holds back until the plan is approved. */
export function isMutating(step: Step): boolean {
  return (
    step.type === 'edit' ||
    step.type === 'delete' ||
    (step.type === 'execute' && !/^(ls|cat|git (status|log|diff))\b/.test(step.command)) ||
    (step.type === 'hub' && step.tool === 'spawn_session') ||
    step.type === 'subagent'
  );
}

function describeStep(s: Step): string {
  switch (s.type) {
    case 'edit':
      return `Edit ${s.path}`;
    case 'delete':
      return `Delete ${s.path}`;
    case 'execute':
      return `Run ${s.command}`;
    case 'subagent':
      return `Delegate: ${s.title}`;
    case 'hub':
      return `Hub: ${s.title ?? s.tool}`;
    default:
      return s.type;
  }
}

/** Tiny real grep over the checkout (skips .git, node_modules, binaries, big files). */
function grep(cwd: string, query: string): { path: string; line: number; text: string }[] {
  const hits: { path: string; line: number; text: string }[] = [];
  let seen = 0;
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (seen > 400 || hits.length > 200) return;
      if (e.name === '.git' || e.name === 'node_modules' || e.name.startsWith(REPO_CONFIG_DIR)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile() && /\.(ts|tsx|js|mjs|json|md|csv|txt|css|html)$/.test(e.name)) {
        seen++;
        if (statSync(abs).size > 200_000) continue;
        const lines = readFileSync(abs, 'utf8').split('\n');
        lines.forEach((text, i) => {
          if (text.includes(query))
            hits.push({ path: path.relative(cwd, abs), line: i + 1, text: text.trim() });
        });
      }
    }
  };
  try {
    walk(cwd);
  } catch {
    /* unreadable dir: report what we have */
  }
  return hits;
}
