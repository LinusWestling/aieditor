import { describe, expect, it } from 'vitest';
import { updateChip } from './updateChip.ts';

describe('updateChip', () => {
  it('shows only for a downloaded update', () => {
    expect(updateChip({ state: 'available', version: '1.2.3' })).toBeNull();
    expect(updateChip({ state: 'downloaded', version: '1.2.3' })).toMatchObject({
      label: 'Update ready',
      busy: false,
    });
  });

  it('is busy while installing and offers a retry after a failure', () => {
    expect(updateChip({ state: 'downloaded', installing: true })).toMatchObject({
      label: 'Restarting…',
      busy: true,
    });
    expect(updateChip({ state: 'downloaded', installError: 'bad signature' })).toMatchObject({
      label: 'Retry update',
      busy: false,
      title: 'bad signature',
    });
  });
});
