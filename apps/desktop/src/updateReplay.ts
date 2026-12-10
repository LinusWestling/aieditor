import type { UpdateEvent } from '@aieditor/shared';

export function createUpdateReplayGate() {
  let active = true;
  let liveArrived = false;
  return {
    live(): boolean {
      if (!active) return false;
      liveArrived = true;
      return true;
    },
    replay(event: UpdateEvent): boolean {
      return active && !liveArrived && event.state !== 'none';
    },
    stop(): void {
      active = false;
    },
  };
}
