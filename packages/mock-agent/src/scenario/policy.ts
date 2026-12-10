/** Step classification both transports apply the same way. */
import path from 'node:path';
import { insideCwd, OutsideCwdError } from '../files.ts';
import type { Step } from '../scenarios.ts';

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

/** A plan entry for a held step when the scenario has no `plan` of its own. */
export function describeStep(s: Step): string {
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

/** An edit that resolves outside the checkout, including through a symlink. */
export function editsOutside(cwd: string, step: Extract<Step, { type: 'edit' }>): boolean {
  try {
    insideCwd(cwd, step.path);
    return false;
  } catch (e) {
    if (e instanceof OutsideCwdError) return true;
    throw e;
  }
}

/** A `read` step that reaches outside the checkout (asks for a wider permission). */
export function readsOutside(step: Extract<Step, { type: 'read' }>): boolean {
  return step.outsideRepo === true || path.isAbsolute(step.path) || step.path.startsWith('..');
}
