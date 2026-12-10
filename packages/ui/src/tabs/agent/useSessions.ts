import type { SessionSummary } from '@aieditor/shared';
import { useSessions } from '../../domains/sessions/data.ts';

/**
 * Every session of every repository, kept current by the session.* events. The sidebar filters it to the
 * active repository or shows all of it (scope), so switching scope or repository needs no new request.
 */
export function useSessionList(): { list: SessionSummary[]; loaded: boolean } {
  const { list, loaded } = useSessions();
  return { list, loaded };
}

/** Ask the settings surface to open a section; false when nothing listens (then say where it is). */
export function openSettings(section: 'approvals'): boolean {
  const detail = { section, accepted: false };
  window.dispatchEvent(new CustomEvent('app:open-settings', { detail }));
  return detail.accepted;
}
