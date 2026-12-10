import type { ApprovalMode } from '@aieditor/shared';
import type { RelaunchOpts } from '../backend.ts';
import type { RelaunchEntry } from './relaunchLog.ts';

interface PendWhy {
  reason: 'model' | 'effort' | 'mode';
  value: string;
  source?: { method: string; role: string };
}

/** A restart that may go now: its log entry, the launch values it applies and its status line. */
export interface RelaunchStep {
  entry: RelaunchEntry;
  model?: string;
  effort?: string;
  statusLine: string;
}

/** What decides whether a queued restart may happen now. */
export interface RelaunchFacts {
  sessionId: string;
  /** The app mode the restart launches with. */
  mode: ApprovalMode;
  /** Sub-agents still running: a restart now would kill them. */
  liveChildren: { id: string; title: string }[];
  /** Claude is idle (or the caller has already waited for the turn itself). */
  turnOver: boolean;
}

/**
 * Model / effort / mode changes waiting for a restart (claude takes them only as launch flags), and
 * when that restart may happen. The session executes the restart.
 */
export class PendingRelaunch {
  /** A mode picked mid-turn: the process still runs the old `--permission-mode` until it restarts when idle. */
  #modeRestart = false;
  /** A model / effort picked while sub-agents run: applied (with the mode) by one restart once none is left. */
  #model: string | undefined;
  #effort: string | undefined;
  /** What the queued restart shows as, who asked, and whether it may stop sub-agents. */
  #why: PendWhy | null = null;
  #force = false;
  #deferred = false;
  #timer: ReturnType<typeof setTimeout> | null = null;

  get modeRestart(): boolean {
    return this.#modeRestart;
  }

  get pending(): boolean {
    return this.#modeRestart || this.#model !== undefined || this.#effort !== undefined;
  }

  /** The user picked the running value again: a queued change to something else is off. */
  drop(reason: 'model' | 'effort'): void {
    if (reason === 'model') this.#model = undefined;
    else this.#effort = undefined;
    if (this.#why?.reason === reason) this.#why = null;
    if (!this.pending) this.#force = false;
  }

  want(reason: 'model' | 'effort', value: string, opts: RelaunchOpts): void {
    if (reason === 'model') this.#model = value;
    else this.#effort = value;
    this.#why = { reason, value, ...(opts.source ? { source: opts.source } : {}) };
    this.#force = Boolean(opts.force);
  }

  wantMode(mode: ApprovalMode, opts: RelaunchOpts): void {
    this.#why = { reason: 'mode', value: mode, ...(opts.source ? { source: opts.source } : {}) };
    this.#force = Boolean(opts.force);
    this.#modeRestart = true;
  }

  /** The restart waits (for the turn or for sub-agents); the log records it as deferred. */
  defer(): void {
    this.#deferred = true;
  }

  /** The session info's `pendingRelaunch`. */
  summary(waitingOn: number): { reason: PendWhy['reason']; value: string; waitingOn: number } | null {
    const w = this.#why;
    return w && this.pending ? { reason: w.reason, value: w.value, waitingOn } : null;
  }

  /**
   * The queued restart, when nothing is in the way: no running sub-agent (unless forced) and the
   * turn over. Taking it clears the queue. Otherwise null, and the restart counts as deferred.
   */
  take(f: RelaunchFacts): RelaunchStep | null {
    const force = this.#force;
    if ((f.liveChildren.length && !force) || !f.turnOver) {
      this.#deferred = true;
      return null;
    }
    const why: PendWhy = this.#why ?? { reason: 'mode', value: f.mode };
    const entry: RelaunchEntry = {
      time: new Date().toISOString(),
      sessionId: f.sessionId,
      reason: why.reason,
      value: why.value,
      trigger: why.source ?? 'internal',
      children: f.liveChildren.map((c) => ({ id: c.id, title: c.title })),
      deferred: this.#deferred,
      forced: force,
    };
    const step: RelaunchStep = {
      entry,
      statusLine:
        why.reason === 'model'
          ? `restarting on ${why.value}`
          : why.reason === 'effort'
            ? `restarting on ${why.value} effort`
            : 'restarting in the new mode',
    };
    if (this.#model !== undefined) step.model = this.#model;
    if (this.#effort !== undefined) step.effort = this.#effort;
    this.#model = this.#effort = undefined;
    this.#modeRestart = false;
    this.#why = null;
    this.#force = false;
    this.#deferred = false;
    this.cancelTimer();
    return step;
  }

  /** The last sub-agent ended: `flush` runs after a short grace (Claude often starts a turn on it). */
  schedule(graceMs: number, flush: () => void): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      flush();
    }, graceMs);
  }

  cancelTimer(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }
}
