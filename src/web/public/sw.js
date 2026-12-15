/*
 * Service worker of the offline shell (design.md of haccp-wave-2, §5), scope "/".
 * - navigations: network first with a 4-second timeout, else the cached shell (one index.html serves every route);
 * - /assets/* (hashed by Vite) and fonts: cache first, at most 300 entries, oldest out first;
 * - /api/ and /pruefung/: never cached; everything else passes through.
 * A new version waits until the page posts 'ready-to-update' (its queue is empty).
 */
const SHELL = 'ohaccp-shell-v1';
const ASSETS = 'ohaccp-assets-v1';
const MAX_ASSETS = 300;
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.add(new Request('/', { cache: 'reload' }))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'ready-to-update') self.skipWaiting();
});

const isShellable = (res) => res.ok && (res.headers.get('content-type') || '').includes('text/html');

async function navigate(request) {
  const cache = await caches.open(SHELL);
  const network = fetch(request).then((res) => {
    if (isShellable(res)) void cache.put('/', res.clone());
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT_MS));
  try {
    const res = await Promise.race([network, timeout]);
    if (res) return res;
  } catch {
    // offline: fall through to the shell
  }
  const shell = await cache.match('/');
  return shell || network;
}

async function asset(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(k);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/pruefung/')) return;
  if (request.mode === 'navigate') return event.respondWith(navigate(request));
  if (url.pathname.startsWith('/assets/') || /\.(woff2?|ttf|otf)$/.test(url.pathname)) return event.respondWith(asset(request));
});
