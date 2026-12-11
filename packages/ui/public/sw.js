// Service worker for the companion PWA (W5). Three jobs, nothing else:
// 1. Keep the app shell so a launch while the computer is unreachable still shows "offline".
// 2. Show push notifications for browsers without Declarative Web Push (Safari handles those itself).
// 3. Open the right screen when a notification is tapped.
const SHELL = 'shell-v1';
const SKIP = ['/api/', '/ws', '/cdn-cgi/', '/hooks/', '/manifest.webmanifest'];
// A navigation that takes longer than this opens the cached shell, which reconnects by itself.
const NAVIGATE_TIMEOUT_MS = 6000;

// Keep the previous offline shell until its replacement's build files have all arrived.
async function cacheShell(res) {
  if (!res.ok) return;
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/assets\/[\w.-]+/g))];
  if (!assets.length) return;
  const c = await caches.open(SHELL);
  const missing = await Promise.all(assets.map(async (url) => ((await c.match(url)) ? null : url)));
  await c.addAll(missing.filter(Boolean));
  await c.put('/', res);
}

// Network first (the shell is no-store). A proxy that answers 502 while the app restarts, or no answer
// at all, must not leave an installed app on a dead error page.
async function navigate(req, keepAlive) {
  const cached = () => caches.match('/');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), NAVIGATE_TIMEOUT_MS);
  try {
    const res = await fetch(req, (await cached()) ? { signal: abort.signal } : undefined);
    if (res.status >= 500) return (await cached()) || res;
    if (res.ok) keepAlive(cacheShell(res.clone()).catch(() => {}));
    return res;
  } catch {
    return (await cached()) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    fetch('/', { cache: 'no-store' })
      .then(cacheShell)
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || SKIP.some((p) => url.pathname.startsWith(p))) return;
  if (req.mode === 'navigate') {
    e.respondWith(navigate(req, (work) => e.waitUntil(work)));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    // Hashed build assets never change: cache first.
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

self.addEventListener('push', (e) => {
  let msg = null;
  try {
    msg = e.data ? e.data.json() : null;
  } catch {
    msg = null;
  }
  const n = msg?.notification || { title: 'Update', navigate: '/' };
  e.waitUntil(
    self.registration.showNotification(n.title, {
      body: n.body || '',
      tag: n.tag,
      silent: !!n.silent,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { navigate: n.navigate || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.navigate || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === target.origin);
      if (open) {
        open.postMessage({ navigate: target.href });
        return open.focus();
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
