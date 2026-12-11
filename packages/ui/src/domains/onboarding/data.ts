import { useApp } from '../../state/app.tsx';
import { useAgentStatus } from '../agents/data.ts';
import { useDevices } from '../remote/data.ts';
import { useSessions } from '../sessions/data.ts';
import { useSettings } from '../settings/data.ts';
import { checklist } from './logic.ts';

/** The Getting started checklist with its live facts. `visible`: not dismissed and something is left. */
export function useChecklist() {
  const { repos, api } = useApp();
  const { agents } = useAgentStatus();
  const { list } = useSessions();
  const devices = useDevices();
  const { settings, patch } = useSettings();
  const saved = settings?.checklist;
  const c = checklist({
    repos: repos.length,
    agentsReady: agents?.filter((a) => a.installed && a.login.status === 'signed-in').length ?? 0,
    sessions: list.length,
    reviewed: saved?.reviewed ?? false,
    previewed: saved?.previewed ?? false,
    phone: devices.list.length > 0,
  });
  return {
    ...c,
    // Desktop only: a phone is the result of the last step, not where to learn the app.
    visible: api.role === 'desktop' && !!settings && !saved?.dismissed && !c.allDone,
    dismiss: () => void patch({ checklist: { dismissed: true } }),
  };
}
