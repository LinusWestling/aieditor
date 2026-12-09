import type { PendingRelaunch } from '@aieditor/shared';

const WHAT: Record<PendingRelaunch['reason'], (v: string) => string> = {
  effort: (v) => `${v} effort`,
  model: (v) => v,
  mode: (v) => `${v} mode`,
};

/** "Switches to medium effort when 1 sub-agent finishes": the quiet line above the composer. */
export function relaunchNotice(p: PendingRelaunch): string {
  const when =
    p.waitingOn > 0
      ? `${p.waitingOn} sub-agent${p.waitingOn === 1 ? '' : 's'} finish${p.waitingOn === 1 ? 'es' : ''}`
      : 'this turn ends';
  return `Switches to ${WHAT[p.reason](p.value)} when ${when}`;
}

/** The inline confirm for "Apply now": it stops the sub-agents that are still running. */
export function relaunchConfirm(p: PendingRelaunch): string {
  return p.waitingOn > 0
    ? `This stops ${p.waitingOn} running sub-agent${p.waitingOn === 1 ? '' : 's'}.`
    : 'Restarts Claude now.';
}
