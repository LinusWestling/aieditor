import { readFile, rm, writeFile } from 'node:fs/promises';
import type { ToolCall } from '@aieditor/shared';
import { fail } from '../../core/errors.ts';
import { isWithin, resolveInside } from '../../core/paths.ts';
import { reverseApply } from '../agents/editPatch.ts';

type Step = { abs: string; rel: string; result: { text: string } | { deleteFile: true } };

/**
 * Undo an agent's edit on disk (ag-revert). Every file is planned first so a conflict changes nothing.
 * Returns the tool call with its reverted changes marked and the files it touched.
 */
export async function revertToolCall(
  root: string,
  call: ToolCall,
): Promise<{ call: ToolCall; files: string[] }> {
  const changes = (call.changes ?? []).filter((c) => c.revertible && c.patch);
  if (!changes.length) return fail('conflict', 'this edit can no longer be reverted');
  const plan: Step[] = [];
  for (const c of changes) {
    const abs = await resolveInside(root, c.path);
    if (!isWithin(root, abs)) return fail('forbidden', 'edit is outside the checkout');
    let current = '';
    try {
      current = await readFile(abs, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return fail('conflict', `${c.path} no longer exists`);
    }
    const result = reverseApply(current, c.patch as string);
    if (!result)
      return fail('conflict', `Later edits touched the same lines in ${c.path}. Revert it in Code review.`);
    plan.push({ abs, rel: c.path, result });
  }
  for (const p of plan) {
    if ('deleteFile' in p.result) await rm(p.abs, { force: true });
    else await writeFile(p.abs, p.result.text);
  }
  return {
    call: {
      ...call,
      changes: call.changes?.map((c) =>
        plan.some((p) => p.rel === c.path) ? { ...c, revertible: false, reverted: true } : c,
      ),
    },
    files: plan.map((p) => p.rel),
  };
}
