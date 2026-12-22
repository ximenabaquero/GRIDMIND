// GridMind's service worker: a faster start, and a page to show without a connection.
// Plain JavaScript on purpose: no build step and no library.
//
// It leaves alone, as if there were no worker at all:
//   - everything that is not a GET
//   - other origins (Supabase, Google sign-in)
//   - /api/* and /auth/*
//   - every other request of the app it doesn't name below (data, RSC payloads…)
//
// It answers:
//   - /_next/static/, /icons/, /sprites/ and the files saved on install: cache first
//   - page navigations: network first, and the /offline page when the network fails
//
// Updates. The page registers this file as /sw.js?build=<id> (app/lib/serviceWorker.ts)
// and the cache carries that id in its name. A deploy therefore installs the worker
// again with an empty cache, and `activate` deletes the caches of the deploys before.
// Bump CACHE_VERSION to drop every cache after changing the rules of this file.

const CACHE_VERSION = "gridmind-static-v1";
const CACHE_PREFIX = "gridmind-";
const OFFLINE_URL = "/offline";
/** Saved on install, besides the offline page and the files it needs, and answered
 *  from the cache like the static files. */
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];
const STATIC_PREFIXES = ["/_next/static/", "/icons/", "/sprites/"];
const NETWORK_ONLY_PREFIXES = ["/api/", "/auth/"];

/** The cache of the build this worker was registered for (`?build=<id>` in its own
 *  address), or the plain versioned name without one. */
function cacheNameFor(scriptUrl) {
  let build = null;
  try {
    build = new URL(scriptUrl).searchParams.get("build");
  } catch {
    // Not an address: the plain name.
  }
  return build && /^[\w.-]{1,40}$/.test(build) ? `${CACHE_VERSION}-${build}` : CACHE_VERSION;
}

const CACHE_NAME = cacheNameFor(self.location.href);

/** What to do with a request: "static" (cache first), "navigate" (network first, then
 *  the offline page) or "ignore" (not ours: the browser deals with it by itself). */
function classifyRequest(request, origin) {
  if (request.method !== "GET") return "ignore";
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return "ignore";
  }
  if (url.origin !== origin) return "ignore";
  const path = url.pathname;
  if (NETWORK_ONLY_PREFIXES.some((prefix) => path === prefix.slice(0, -1) || path.startsWith(prefix))) return "ignore";
  if (PRECACHE_URLS.includes(path) || STATIC_PREFIXES.some((prefix) => path.startsWith(prefix))) return "static";
  return request.mode === "navigate" ? "navigate" : "ignore";
}

/** The files a page needs to look and work as built (styles, scripts, fonts), read
 *  from its HTML. */
function staticAssetsIn(html) {
  return [...new Set(html.match(/\/_next\/static\/[^"'\s\\<>()]+/g) ?? [])];
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  // The one thing the worker cannot do without: with no copy of the offline page the
  // install fails, and the browser tries again on the next visit.
  const page = await fetch(OFFLINE_URL, { cache: "no-cache" });
  if (page.status !== 200 || page.redirected) throw new Error(`${OFFLINE_URL} answered ${page.status}`);
  const html = await page.clone().text();
  await cache.put(OFFLINE_URL, page);
  // The rest is a bonus: one missing file must not leave the app without a worker.
  await Promise.allSettled(
    [...PRECACHE_URLS, ...staticAssetsIn(html)].map(async (url) => {
      const response = await fetch(url);
      if (response.status === 200) await cache.put(url, response);
    }),
  );
}

async function cacheFirst(event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(event.request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(event.request);
  // Only a whole answer of our own: never an error, a partial one or an opaque one.
  if (response.status === 200 && response.type === "basic") {
    event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
  }
  return response;
}

async function networkFirst(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const offline = await cache.match(OFFLINE_URL, { ignoreVary: true });
    if (!offline) throw error;
    if (new URL(request.url).pathname === OFFLINE_URL) return offline;
    // A redirect, not the offline page under the address that failed: the page React
    // starts is then the one the address names.
    return Response.redirect(new URL(OFFLINE_URL, self.location.origin).href, 302);
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      const old = names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME);
      await Promise.all(old.map((name) => caches.delete(name)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const kind = classifyRequest(event.request, self.location.origin);
  if (kind === "static") event.respondWith(cacheFirst(event));
  else if (kind === "navigate") event.respondWith(networkFirst(event.request));
  // "ignore": no respondWith, so the request goes to the network untouched.
});
