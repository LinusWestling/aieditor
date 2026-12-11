import type { ProviderId } from '@aieditor/shared';
import { usePref } from '../../design/hooks/usePref.ts';

export function useHiddenModels(provider: ProviderId) {
  const [stored, setStored] = usePref(`agent.hiddenModels.${provider}`, '[]');
  let hidden = new Set<string>();
  try {
    const ids: unknown = JSON.parse(stored);
    if (Array.isArray(ids)) hidden = new Set(ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    // Invalid local preferences fall back to showing every model.
  }
  const setVisible = (id: string, visible: boolean) => {
    const next = new Set(hidden);
    if (visible) next.delete(id);
    else next.add(id);
    setStored(JSON.stringify([...next]));
  };
  return { hidden, setVisible };
}
