// Service worker for the companion PWA (W5). Three jobs, nothing else:
// 1. Keep the app shell so a launch while the computer is unreachable still shows "offline".
// 2. Show push notifications for browsers without Declarative Web Push (Safari handles those itself).
// 3. Open the right screen when a notification is tapped.
const SHELL = 'shell-v1';
const SKIP = ['/api/', '/ws', '/cdn-cgi/', '/hooks/', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['/', '/icons/icon-192.png']))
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
    // Network first: the shell is no-store; fall back to the last copy when offline.
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    );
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
