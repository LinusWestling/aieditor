import {
  APP_NAME,
  type PermissionRequest,
  PROVIDERS,
  type ProviderUsage,
  type SessionSummary,
  type SpawnRequest,
} from '@aieditor/shared';
import type { EventBus } from '../../core/events.ts';
import type { Logger } from '../../core/log.ts';
import type { Devices } from './devices.ts';
import type { DeclarativePush, WebPushSender } from './webpush.ts';

/** What the lock screen may show (§4.7, NOTES q18): repo and session names only. Never commands or code. */
export interface PushNote {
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
const hhmm = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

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

export function spawnNote(req: SpawnRequest, parent: SessionSummary | undefined, repo: string): PushNote {
  return {
    title: `Spawn request · ${repo}`,
    body: `${label(parent?.provider)} wants to start a ${PROVIDERS[req.provider].label} session.`,
    path: `/?session=${encodeURIComponent(req.parentSessionId)}`,
    topic: req.id,
    ttl: 600,
  };
}

export function finishedNote(s: SessionSummary, repo: string): PushNote {
  const reported = s.origin === 'hub' || s.parentId;
  return {
    title: `Session finished · ${repo}`,
    body: reported ? `“${clip(s.title)}” reported back.` : `“${clip(s.title)}” is done.`,
    path: `/?session=${encodeURIComponent(s.id)}`,
    topic: `done${s.id}`,
    ttl: 86_400,
  };
}

export function limitNote(u: ProviderUsage, s: SessionSummary | undefined, repo: string): PushNote {
  const until = hhmm(u.limitHit?.resetsAt);
  return {
    title: `Limit reached · ${repo}`,
    body: `${PROVIDERS[u.provider].label} paused${until ? ` until ${until}` : ''}. Continue with another provider?`,
    path: s ? `/?session=${encodeURIComponent(s.id)}` : '/',
    topic: `limit${u.provider}`,
    ttl: 3600,
  };
}

const BUSY: ReadonlySet<SessionSummary['state']> = new Set(['starting', 'running', 'waiting']);

/**
 * A top-level session's turn ended: it went from working to idle (or done). Not when the user
 * stopped it, not an archive (state `done` too), not CLI sub-agents or hub children: those report
 * to their parent, which keeps working, and a fan-out would push once per child.
 */
export function turnFinished(before: SessionSummary, s: SessionSummary): boolean {
  if (s.archived || s.parentId || s.origin === 'subagent') return false;
  if (!BUSY.has(before.state)) return false;
  return s.state === 'done' || (s.state === 'idle' && s.statusLine !== 'stopped');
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

/**
 * Sends a push on `permission.requested`, `hub.spawnRequested`, a session that finished and a
 * limit hit (D7). Session titles come from the bus (no import of the sessions module).
 */
export class PushNotifier {
  #d: NotifierDeps;
  #sessions = new Map<string, SessionSummary>();
  #limited = new Set<string>();
  #spawnsSent = new Set<string>();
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
          void this.send(finishedNote(s, d.repoName(s.repoId)));
        break;
      }
      case 'session.removed':
        this.#sessions.delete((data as { sessionId: string }).sessionId);
        break;
      case 'permission.requested': {
        const r = data as PermissionRequest;
        const s = this.#sessions.get(r.sessionId);
        void this.send(approvalNote(r, s, s ? d.repoName(s.repoId) : APP_NAME));
        break;
      }
      case 'hub.spawnRequested': {
        // Re-emitted when a card changes (live child counts, queued, limit re-check): push once, and
        // never for a queued spawn, which starts by itself when a slot frees up.
        const r = data as SpawnRequest;
        if (r.state === 'queued' || this.#spawnsSent.has(r.id)) break;
        this.#spawnsSent.add(r.id);
        const p = this.#sessions.get(r.parentSessionId);
        void this.send(spawnNote(r, p, p ? d.repoName(p.repoId) : APP_NAME));
        break;
      }
      case 'hub.spawnResolved':
        this.#spawnsSent.delete((data as { requestId: string }).requestId);
        break;
      case 'usage.updated': {
        const u = data as ProviderUsage;
        if (!u.limitHit) {
          this.#limited.delete(u.provider);
          break;
        }
        if (this.#limited.has(u.provider)) break;
        this.#limited.add(u.provider);
        const s = [...this.#sessions.values()]
          .filter((x) => x.provider === u.provider)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        void this.send(limitNote(u, s, s ? d.repoName(s.repoId) : APP_NAME));
        break;
      }
    }
  }

  /** Encrypt and send to every subscribed device that isn't looking at the app right now. */
  async send(
    note: PushNote,
    opts: { includeConnected?: boolean } = {},
  ): Promise<{ sent: number; failed: number }> {
    const d = this.#d;
    const live = opts.includeConnected ? new Set<string>() : d.connectedDeviceIds();
    const targets = d.devices.pushTargets().filter((t) => !live.has(t.deviceId));
    if (!targets.length) return { sent: 0, failed: 0 };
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
    let sent = 0;
    let failed = 0;
    await Promise.all(
      targets.map(async (t) => {
        try {
          const r = await sender.send(t.sub, msg, { ttl: note.ttl, topic: note.topic });
          if (r.gone) await d.devices.dropPushEndpoint(t.sub.endpoint);
          if (r.ok) sent += 1;
          else {
            failed += 1;
            d.log.warn('push refused', { status: r.status, device: t.deviceId });
          }
        } catch (e) {
          failed += 1;
          d.log.warn('push failed', { device: t.deviceId, error: String(e) });
        }
      }),
    );
    return { sent, failed };
  }
}
