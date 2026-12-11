import type { UpdateEvent } from '@aieditor/shared';

export interface UpdateChipView {
  label: string;
  tone: 'ac' | 'bad';
  busy: boolean;
  title: string;
}

/** What the top-bar update chip shows; null until an update is downloaded. */
export function updateChip(u: UpdateEvent): UpdateChipView | null {
  if (u.state !== 'downloaded') return null;
  if (u.installing)
    return { label: 'Restarting…', tone: 'ac', busy: true, title: 'Installing the update, then restarting' };
  if (u.installError) return { label: 'Retry update', tone: 'bad', busy: false, title: u.installError };
  return {
    label: 'Update ready',
    tone: 'ac',
    busy: false,
    title: `Install ${u.version} and restart. Running sessions and dev servers stop.`,
  };
}
