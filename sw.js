const RELEASE = 'b7e3afd8bc6fa35093ee143d1093955fbad40cf59525e7de9864a1460f3566db';
const CACHE_PREFIX = 'azeroth-strike-';
const CACHE_NAME = `${CACHE_PREFIX}${RELEASE}`;
const SHELL = [
  './',
  'index.html',
  'app.js',
  'style.css',
  'manifest.webmanifest',
  'icon.svg',
  'build.json',
];

const scope = self.registration.scope;
const currentUrl = relative => new URL(relative, scope).href;

async function cacheResponse(cache, request, response) {
  if (response.ok && response.status !== 206) {
    try {
      await cache.put(request, response.clone());
    } catch {
      // A full cache must not turn a successful network response into a failed request.
    }
  }
  return response;
}

async function cacheFirst(request, fallback = null) {
  const cache = await caches.open(CACHE_NAME);
  const key = fallback ?? request;
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (fallback) await cacheResponse(cache, key, response);
  else if (request.cache !== 'reload') await cacheResponse(cache, request, response);
  return response;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const url = new URL(request.url);
  const key = url.pathname.endsWith('/build.json') ? currentUrl('build.json') : request;
  try {
    const response = await fetch(request);
    await cacheResponse(cache, key, response);
    return response;
  } catch {
    return (await cache.match(key, { ignoreSearch: true })) ?? Response.error();
  }
}

async function navigationRequest(event) {
  try {
    return await cacheFirst(event.request, currentUrl('index.html'));
  } catch {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(currentUrl('index.html'))) ?? Response.error();
  }
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL.map(currentUrl))));
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;
  if (request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigationRequest(event));
    return;
  }
  if (url.pathname.endsWith('/build.json')) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(cacheFirst(request));
});

self.addEventListener('message', event => {
  const message = event.data;
  if (message?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
  if (message?.type === 'CLEAR_RELEASE_CACHES') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      const targets = keys.filter(key => key.startsWith(CACHE_PREFIX));
      await Promise.all(targets.map(key => caches.delete(key)));
      event.source?.postMessage({ type: 'CACHES_CLEARED', count: targets.length });
    })());
  }
  if (message?.type === 'PRUNE_OLD_RELEASES') {
    event.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map(key => caches.delete(key)));
    })());
  }
});
