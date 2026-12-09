import type { AgentBackendInfo, BackendId, ModelOption, ProviderId, UsageWindow } from '@aieditor/shared';
import { PROVIDERS } from '@aieditor/shared';

/** Backends of a provider worth offering: the ones the computer reports (all of them until it has). */
export function backendsFor(p: ProviderId, agents: AgentBackendInfo[] | null): BackendId[] {
  const all = PROVIDERS[p].backends;
  if (!agents) return all;
  const known = all.filter((b) => agents.some((a) => a.backend === b));
  return known.length ? known : all;
}

/** The backend a provider starts with: the picked one if still offered, else the first ready one. */
export function pickBackend(
  p: ProviderId,
  agents: AgentBackendInfo[] | null,
  chosen: BackendId | null,
): BackendId | undefined {
  const list = backendsFor(p, agents);
  if (chosen && list.includes(chosen)) return chosen;
  const mine = (agents ?? []).filter((a) => a.provider === p && list.includes(a.backend));
  const ready =
    mine.find((a) => a.installed && a.login.status === 'signed-in') ??
    mine.find((a) => a.installed && a.login.status !== 'signed-out') ??
    mine.find((a) => a.installed);
  return ready?.backend ?? list[0];
}

/**
 * Model options for the picker: what the backend lists, the default (empty id) first. A saved default the
 * backend did not list stays selectable, so the computer's setting is never silently dropped.
 */
export function modelChoices(
  listed: ModelOption[] | null | undefined,
  selected: string,
): Array<{ id: string; label: string }> {
  const out = [
    { id: '', label: 'CLI default' },
    ...(listed ?? []).map((m) => ({ id: m.id, label: m.label })),
  ];
  if (selected && !out.some((o) => o.id === selected)) out.push({ id: selected, label: selected });
  return out;
}

/** The effort to preselect: the computer's default if this backend takes it, else none (the CLI's own). */
export function initialEffort(efforts: string[] | undefined, preferred: string | undefined): string {
  return preferred && efforts?.includes(preferred) ? preferred : '';
}

/** Session window first, then weekly, then whatever else the CLI reports; nothing is invented. */
export function orderWindows(windows: UsageWindow[]): UsageWindow[] {
  const rank = (w: UsageWindow) => (w.id === 'session' ? 0 : w.id === 'weekly' ? 1 : 2);
  return [...windows].sort((a, b) => rank(a) - rank(b));
}

/** "14:30" when it resets today, else "Fri 14:30"; empty when not reported or unparsable. */
export function resetLabel(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `↻ ${time}`;
  return `↻ ${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}
