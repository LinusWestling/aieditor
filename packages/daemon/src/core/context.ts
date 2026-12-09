import type { RepoRegistry } from '../modules/repos/registry.ts';
import type { SessionRegistry } from '../modules/sessions/registry.ts';
import type { SettingsStore } from '../modules/settings/store.ts';
import type { DaemonConfig } from './config.ts';
import type { EventBus } from './events.ts';
import type { Logger } from './log.ts';

/**
 * Shared services handed to every module. Keep this small: modules talk to each other
 * through these services and the event bus, not by importing each other's internals.
 */
export interface DaemonContext {
  config: DaemonConfig;
  bus: EventBus;
  log: Logger;
  repos: RepoRegistry;
  settings: SettingsStore;
  /** Agent sessions, chat items, approvals (W2). See modules/sessions/registry.ts. */
  sessions: SessionRegistry;
}
