import { PROVIDERS, type ProviderId } from '@aieditor/shared';
import type { DaemonContext } from '../../core/context.ts';
import type { Router } from '../../core/router.ts';
import { readAcpUsage } from './acp.ts';
import { ClaudeStatusLineWatcher } from './claude-watcher.ts';
import { ensureShim } from './statuslineShim.ts';
import { type Clock, UsageStore } from './store.ts';

export { readAcpUsage } from './acp.ts';
export { claudeStatusLineSetting, parseClaudeStatusLine } from './claude-statusline.ts';
export { type UsageEnvelope, usageEnvelopeSchema } from './envelope.ts';
export { ensureShim, STATUSLINE_SHIM_SOURCE } from './statuslineShim.ts';
export { type Clock, UsageStore } from './store.ts';

/**
 * Per-provider usage/limits readers (D30, D35). Report only what a CLI reports; unavailable → available:false (n/a).
 *
 * Owner: W7. Methods: usage.snapshot, usage.refresh. Event: usage.updated. See README.md.
 * The daemon has no module stop hook: watchers and timers are unref'd so the module never keeps the
 * process alive, and `stopUsage()` releases them for whoever wants an explicit shutdown (tests).
 */
const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];
const running = new Set<() => void>();

export function stopUsage(): void {
  for (const stop of running) stop();
  running.clear();
}

export function registerUsage(router: Router, ctx: DaemonContext, opts: { clock?: Clock } = {}): UsageStore {
  const store = new UsageStore(ctx.sessions, ctx.bus, opts.clock);
  const watcher = new ClaudeStatusLineWatcher(ctx.config.dataDir, store, ctx.sessions);

  ctx.sessions.setUsageListener((session, raw) => {
    const report = readAcpUsage(raw, session.backend);
    if (report)
      store.report({ sessionId: session.id, provider: session.provider, backend: session.backend }, report);
  });

  // Files of a session that did not exist yet start counting once it does; removed ones stop.
  const offBus = ctx.bus.onAny((topic) => {
    if (topic === 'session.created' || topic === 'session.removed')
      for (const p of PROVIDER_IDS) store.changed(p);
  });

  try {
    ensureShim(ctx.config.dataDir);
  } catch (e) {
    ctx.log.warn('usage: could not write the status-line shim', { error: String(e) });
  }
  void watcher.start().catch((e) => ctx.log.warn('usage: status-line watcher failed', { error: String(e) }));
  void store.refreshLogin();

  running.add(() => {
    offBus();
    watcher.stop();
    store.dispose();
  });

  ctx.onStop.push(stopUsage);

  router.register('usage.snapshot', () => store.snapshot());
  router.register('usage.refresh', async () => {
    // A CLI cannot be asked to report more: re-read what is on disk and re-probe login.
    await Promise.all([watcher.rescan(), store.refreshLogin(true)]);
    return store.snapshot();
  });
  return store;
}
