// Registers the service worker (public/sw.js) in production builds only.
//
// A development server must never sit behind it: the worker would answer with the code
// it cached before. `next start` and `next dev` share localhost:<port>, so outside
// production this also takes away the worker a production build left on that address.

export const SERVICE_WORKER_PATH = "/sw.js";
/** Every cache the worker makes starts like this (CACHE_PREFIX in public/sw.js). */
export const SERVICE_WORKER_CACHE_PREFIX = "gridmind-";

/** The address to register: the build's id goes in it, so each deploy installs the
 *  worker again and starts a clean cache (see public/sw.js). */
export function serviceWorkerUrl(buildId: string | undefined): string {
  return buildId && /^[\w.-]{1,40}$/.test(buildId) ? `${SERVICE_WORKER_PATH}?build=${buildId}` : SERVICE_WORKER_PATH;
}

function isOurs(registration: ServiceWorkerRegistration): boolean {
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  try {
    return !!worker && new URL(worker.scriptURL).pathname === SERVICE_WORKER_PATH;
  } catch {
    return false;
  }
}

async function removeServiceWorker(container: ServiceWorkerContainer, cacheStorage: CacheStorage | undefined) {
  const registrations = await container.getRegistrations();
  await Promise.all(registrations.filter(isOurs).map((registration) => registration.unregister()));
  if (!cacheStorage) return;
  const names = await cacheStorage.keys();
  await Promise.all(
    names.filter((name) => name.startsWith(SERVICE_WORKER_CACHE_PREFIX)).map((name) => cacheStorage.delete(name)),
  );
}

interface Environment {
  production?: boolean;
  buildId?: string;
  /** `navigator`, when there is one. */
  nav?: { serviceWorker?: ServiceWorkerContainer };
  cacheStorage?: CacheStorage;
}

/** Registers the worker in production and removes it anywhere else. Never throws and
 *  never tells the user: the app works the same without a worker. */
export async function setUpServiceWorker({
  production = process.env.NODE_ENV === "production",
  buildId = process.env.NEXT_PUBLIC_BUILD_ID,
  nav = typeof navigator === "undefined" ? undefined : navigator,
  cacheStorage = typeof caches === "undefined" ? undefined : caches,
}: Environment = {}): Promise<void> {
  // Missing in old browsers and on pages served without HTTPS.
  const container = nav && "serviceWorker" in nav ? nav.serviceWorker : undefined;
  if (!container) return;
  try {
    if (production) {
      // updateViaCache "none": the browser never reads the worker from its HTTP cache.
      await container.register(serviceWorkerUrl(buildId), { scope: "/", updateViaCache: "none" });
    } else {
      await removeServiceWorker(container, cacheStorage);
    }
  } catch (error) {
    console.warn("[ServiceWorker] Could not set up the service worker:", error);
  }
}
