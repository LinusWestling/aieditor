// The companion's service worker (packages/ui/public/sw.js), run against a fake cache and network.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

type Handler = (e: Record<string, unknown>) => void;

function load(network: (url: string) => Response) {
  const cache = new Map<string, Response>();
  const handlers = new Map<string, Handler>();
  const url = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
  const get = async (r: string) => cache.get(url(r))?.clone();
  const fetch = async (r: string | { url: string }) => network(url(r));
  const store = {
    match: get,
    put: async (r: string, res: Response) => void cache.set(url(r), res),
    addAll: async (list: string[]) => {
      for (const u of list) cache.set(u, await fetch(u));
    },
  };
  const self = {
    addEventListener: (name: string, h: Handler) => handlers.set(name, h),
    skipWaiting: () => {},
    location: { origin: 'https://mac' },
  };
  runInNewContext(readFileSync('packages/ui/public/sw.js', 'utf8'), {
    self,
    caches: { open: async () => store, match: get },
    fetch,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  });
  return { cache, handlers };
}

it('precaches the build the shell names and serves it over a proxy error page', async () => {
  let down = false;
  const { cache, handlers } = load((u) =>
    down
      ? new Response('bad gateway', { status: 502 })
      : new Response(u === '/' ? '<script src="/assets/index-a1.js"></script>' : 'js'),
  );
  let installed: Promise<unknown> = Promise.resolve();
  handlers.get('install')?.({ waitUntil: (p: Promise<unknown>) => (installed = p) });
  await installed;
  expect([...cache.keys()]).toContain('/assets/index-a1.js');

  down = true;
  let answer: Promise<Response> | undefined;
  handlers.get('fetch')?.({
    request: { method: 'GET', mode: 'navigate', url: 'https://mac/' },
    respondWith: (p: Promise<Response>) => (answer = p),
  });
  expect(await (await answer)?.text()).toContain('index-a1');
});
