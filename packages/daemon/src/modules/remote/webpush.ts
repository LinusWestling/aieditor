import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  type KeyObject,
  randomBytes,
  sign,
} from 'node:crypto';
import path from 'node:path';
import type { WebPushSubscription } from '@aieditor/shared';
import { readJson, writeJson } from '../../core/jsonFile.ts';

/**
 * Standard Web Push (VAPID, RFC 8292) with aes128gcm payload encryption (RFC 8291, RFC 8188),
 * built on node:crypto so there's no extra dependency (D27). Payloads are Declarative Web Push
 * JSON (`web_push: 8030`, iOS 18.4+); the service worker shows the same JSON on other browsers.
 */

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
const fromB64u = (s: string) => Buffer.from(s, 'base64url');

export interface VapidKeys {
  /** Uncompressed P-256 point, base64url (65 bytes). This is `applicationServerKey`. */
  publicKey: string;
  /** Private scalar, base64url (32 bytes). Stays in the data dir (0600). */
  privateKey: string;
}

/** One VAPID key pair per install, kept in `<dataDir>/vapid.json`. A new key breaks old subscriptions. */
export async function loadOrCreateVapid(dataDir: string): Promise<VapidKeys> {
  const file = path.join(dataDir, 'vapid.json');
  const stored = await readJson<Partial<VapidKeys>>(file, {});
  if (stored.publicKey && stored.privateKey) return stored as VapidKeys;
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const keys = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
  await writeJson(file, keys);
  return keys;
}

function vapidPrivateKeyObject(keys: VapidKeys): KeyObject {
  const pub = fromB64u(keys.publicKey);
  return createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: keys.privateKey,
      x: b64u(pub.subarray(1, 33)),
      y: b64u(pub.subarray(33, 65)),
    },
    format: 'jwk',
  });
}

/** ES256 JWT for the push service origin. Apple: `exp` ≤ 1 day; don't re-sign more than hourly. */
export function vapidJwt(keys: VapidKeys, audience: string, subject: string, nowSec: number): string {
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud: audience, exp: nowSec + 12 * 3600, sub: subject })));
  const data = `${header}.${claims}`;
  const sig = sign('sha256', Buffer.from(data), {
    key: vapidPrivateKeyObject(keys),
    dsaEncoding: 'ieee-p1363',
  });
  return `${data}.${b64u(sig)}`;
}

const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();

/** RFC 8291 §3.4 + RFC 8188: one record, aes128gcm. Returns the full request body. */
export function encryptPayload(
  sub: WebPushSubscription,
  plaintext: Buffer,
  opts: { salt?: Buffer; serverKeys?: { pub: Buffer; priv: Buffer } } = {},
): Buffer {
  const uaPublic = fromB64u(sub.keys.p256dh);
  const authSecret = fromB64u(sub.keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys');
  const ecdh = createECDH('prime256v1');
  if (opts.serverKeys) ecdh.setPrivateKey(opts.serverKeys.priv);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? randomBytes(16);

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0 || ua_public || as_public, 32)
  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);

  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  // Padding delimiter 0x02 marks the last (only) record.
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final()]);
  const tag = cipher.getAuthTag();
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body, tag]);
}

/** Declarative Web Push message (WebKit "Meet Declarative Web Push"). Lock-screen safe: no commands. */
export interface DeclarativePush {
  web_push: 8030;
  notification: {
    title: string;
    body?: string;
    navigate: string;
    lang?: string;
    tag?: string;
    silent?: boolean;
  };
  app_badge?: number;
}

export interface PushResult {
  status: number;
  /** The subscription is gone (404/410): delete it. */
  gone: boolean;
  ok: boolean;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: Buffer },
) => Promise<{ status: number }>;

/** Sends encrypted pushes. Caches one JWT per push-service origin for an hour. */
export class WebPushSender {
  #keys: VapidKeys;
  #subject: () => string;
  #fetch: FetchLike;
  #now: () => number;
  #jwts = new Map<string, { jwt: string; at: number }>();

  constructor(opts: { keys: VapidKeys; subject: () => string; fetch?: FetchLike; now?: () => number }) {
    this.#keys = opts.keys;
    this.#subject = opts.subject;
    this.#fetch =
      opts.fetch ??
      ((url, init) =>
        fetch(url, { ...init, body: new Uint8Array(init.body), signal: AbortSignal.timeout(15_000) }));
    this.#now = opts.now ?? Date.now;
  }

  get publicKey(): string {
    return this.#keys.publicKey;
  }

  #jwtFor(audience: string): string {
    const now = this.#now();
    const hit = this.#jwts.get(audience);
    if (hit && now - hit.at < 3600_000) return hit.jwt;
    const jwt = vapidJwt(this.#keys, audience, this.#subject(), Math.floor(now / 1000));
    this.#jwts.set(audience, { jwt, at: now });
    return jwt;
  }

  async send(
    sub: WebPushSubscription,
    message: DeclarativePush,
    opts: { ttl: number; topic?: string; urgency?: 'very-low' | 'low' | 'normal' | 'high' },
  ): Promise<PushResult> {
    const endpoint = new URL(sub.endpoint);
    if (endpoint.protocol !== 'https:') throw new Error('push endpoint must be https');
    const plaintext = Buffer.from(JSON.stringify(message));
    if (plaintext.length > 3900) throw new Error('push payload too large');
    const body = encryptPayload(sub, plaintext);
    const headers: Record<string, string> = {
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(Math.max(0, Math.floor(opts.ttl))),
      urgency: opts.urgency ?? 'high',
      authorization: `vapid t=${this.#jwtFor(endpoint.origin)}, k=${this.#keys.publicKey}`,
    };
    // Topic: ≤32 chars of the URL-safe base64 alphabet. A newer push with the same topic replaces an undelivered one.
    if (opts.topic) headers.topic = opts.topic.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
    const res = await this.#fetch(sub.endpoint, { method: 'POST', headers, body });
    return { status: res.status, gone: res.status === 404 || res.status === 410, ok: res.status < 300 };
  }
}
