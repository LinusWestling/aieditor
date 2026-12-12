import { APP_NAME, type PermissionRequest, PROVIDERS, type SessionSummary } from '@aieditor/shared';
import type { EventBus } from '../../core/events.ts';
import type { Logger } from '../../core/log.ts';
import type { Devices } from './devices.ts';
import type { DeclarativePush, WebPushSender } from './webpush.ts';

/** What the lock screen may show (§4.7, NOTES q18): repo and session names only. Never commands or code. */
interface PushNote {
  title: string;
  body: string;
  /** Path + query inside the app, e.g. `/?session=abc`. */
  path: string;
  /** Replaces an undelivered push with the same topic. */
  topic: string;
  ttl: number;
}

const WHAT: Record<PermissionRequest['kind'], string> = {
  shell: 'run a command',
  network: 'use the network',
  'outside-repo': 'work outside the repo',
  edit: 'edit files',
  mcp: 'use a tool',
  spawn: 'start a session',
  question: 'ask you something',
  other: 'do something that needs your OK',
};

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const label = (p: SessionSummary['provider'] | undefined) => (p ? PROVIDERS[p].label : 'An agent');

export function approvalNote(req: PermissionRequest, s: SessionSummary | undefined, repo: string): PushNote {
  const where = s ? ` in “${clip(s.title)}”` : '';
  return {
    title: req.questions ? `Question · ${repo}` : `Approval needed · ${repo}`,
    body: req.questions
      ? `${label(s?.provider)} asks${where}: ${clip(req.title, 100)}`
      : `${label(s?.provider)} wants to ${WHAT[req.kind] ?? WHAT.other}${where}.`,
    // `req` lets the phone say "already handled" when it was answered elsewhere (ph-stale).
    path: `/?session=${encodeURIComponent(req.sessionId)}&req=${encodeURIComponent(req.id)}`,
    topic: req.id,
    ttl: 600, // an old approval push is stale anyway (ph-stale)
  };
}

function finishedNote(s: SessionSummary, repo: string): PushNote {
  return {
    title: `Session finished · ${repo}`,
    body: `“${clip(s.title)}” is done.`,
    path: `/?session=${encodeURIComponent(s.id)}`,
    topic: `done${s.id}`,
    ttl: 86_400,
  };
}

/** A top-level session completed an active turn. Repeated idle updates leave the state unchanged. */
function turnFinished(before: SessionSummary, session: SessionSummary): boolean {
  return (
    (before.state === 'running' || before.state === 'waiting') &&
    before.statusLine !== 'stopping' &&
    session.state === 'idle' &&
    !session.archived &&
    !session.parentId &&
    session.origin !== 'subagent' &&
    session.statusLine !== 'stopped' &&
    session.statusLine !== 'interrupted' &&
    session.statusLine !== 'error · your turn'
  );
}

export interface NotifierDeps {
  bus: EventBus;
  log: Logger;
  devices: Devices;
  sender: () => Promise<WebPushSender>;
  repoName: (repoId: string) => string;
  /** Remote app origin (navigate URLs must be absolute and on the PWA's origin). */
  appOrigin: () => string;
  /** Devices with a live socket see it in the app; no push to them. */
  connectedDeviceIds: () => Set<string>;
}

/** Sends pushes for permission requests and completed top-level turns (D7). */
export class PushNotifier {
  #d: NotifierDeps;
  #sessions = new Map<string, SessionSummary>();
  #off: () => void;

  constructor(deps: NotifierDeps) {
    this.#d = deps;
    this.#off = deps.bus.onAny((topic, data) => {
      try {
        this.#on(topic, data);
      } catch (e) {
        deps.log.error('push trigger failed', { topic, error: String(e) });
      }
    });
  }

  dispose(): void {
    this.#off();
  }

  #on(topic: string, data: unknown): void {
    const d = this.#d;
    switch (topic) {
      case 'session.created':
      case 'session.updated': {
        const s = data as SessionSummary;
        const before = this.#sessions.get(s.id);
        this.#sessions.set(s.id, s);
        if (topic === 'session.updated' && before && turnFinished(before, s))
          void this.#send(finishedNote(s, d.repoName(s.repoId)));
        break;
      }
      case 'session.removed':
        this.#sessions.delete((data as { sessionId: string }).sessionId);
        break;
      case 'permission.requested': {
        const r = data as PermissionRequest;
        const s = this.#sessions.get(r.sessionId);
        void this.#send(approvalNote(r, s, s ? d.repoName(s.repoId) : APP_NAME));
        break;
      }
    }
  }

  /** Encrypt and send to every subscribed device that isn't looking at the app right now. */
  async #send(note: PushNote): Promise<void> {
    const d = this.#d;
    const live = d.connectedDeviceIds();
    const targets = d.devices.pushTargets().filter((t) => !live.has(t.deviceId));
    if (!targets.length) return;
    const sender = await d.sender();
    const msg: DeclarativePush = {
      web_push: 8030,
      notification: {
        title: note.title,
        body: note.body,
        navigate: new URL(note.path, d.appOrigin()).href,
        tag: note.topic,
      },
    };
    await Promise.all(
      targets.map(async (t) => {
        try {
          const r = await sender.send(t.sub, msg, { ttl: note.ttl, topic: note.topic });
          if (r.gone) await d.devices.dropPushEndpoint(t.sub.endpoint);
          if (!r.ok) d.log.warn('push refused', { status: r.status, device: t.deviceId });
        } catch (e) {
          d.log.warn('push failed', { device: t.deviceId, error: String(e) });
        }
      }),
    );
  }
}
