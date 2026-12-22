import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { OFFLINE_PATH } from "@/app/lib/openPages";
import { SERVICE_WORKER_CACHE_PREFIX } from "@/app/lib/serviceWorker";

// Runs the real public/sw.js, with a `self`, a cache storage and a network of our own.

const SOURCE = readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");
const ORIGIN = "https://gridmind.test";

type Kind = "static" | "navigate" | "ignore";
interface FakeRequest {
  method: string;
  url: string;
  mode: string;
}
type Target = string | FakeRequest;
type Fetch = (input: Target, init?: { cache?: string }) => Promise<Response>;

interface Internals {
  classifyRequest(request: FakeRequest, origin: string): Kind;
  staticAssetsIn(html: string): string[];
  cacheNameFor(scriptUrl: string): string;
  CACHE_NAME: string;
  OFFLINE_URL: string;
  PRECACHE_URLS: string[];
}

const hrefOf = (target: Target) => new URL(typeof target === "string" ? target : target.url, ORIGIN).href;
const pathOf = (target: Target) => hrefOf(target).replace(ORIGIN, "");

class FakeCache {
  readonly entries = new Map<string, Response>();
  put = vi.fn(async (target: Target, response: Response) => {
    this.entries.set(hrefOf(target), response);
  });
  async match(target: Target) {
    return this.entries.get(hrefOf(target))?.clone();
  }
  get paths() {
    return [...this.entries.keys()].map(pathOf);
  }
}

class FakeCacheStorage {
  readonly byName = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.byName.has(name)) this.byName.set(name, new FakeCache());
    return this.byName.get(name)!;
  }
  async keys() {
    return [...this.byName.keys()];
  }
  async delete(name: string) {
    return this.byName.delete(name);
  }
}

/** A response of the app's own origin, as the browser hands it to the worker. */
const own = (body: string | null, init?: ResponseInit) =>
  Object.defineProperty(new Response(body, init), "type", { value: "basic" });

const OFFLINE_HTML = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="/_next/static/chunks/styles.css"/>
<link rel="preload" as="font" href="/_next/static/media/font.woff2" crossorigin=""/>
<script src="/_next/static/chunks/main.js" async=""></script>
</head><body><h1>Sin conexión</h1>
<script>self.__next_f.push([1,"[\\"/_next/static/chunks/page.js\\",\\"/_next/static/chunks/main.js\\"]"])</script>
</body></html>`;
const OFFLINE_ASSETS = [
  "/_next/static/chunks/styles.css",
  "/_next/static/media/font.woff2",
  "/_next/static/chunks/main.js",
  "/_next/static/chunks/page.js",
];

/** A network that answers the given paths and fails like a dropped connection for the rest. */
function network(routes: Record<string, () => Response>) {
  return vi.fn<Fetch>(async (input) => {
    const answer = routes[pathOf(input)];
    if (!answer) throw new TypeError("Failed to fetch");
    return answer();
  });
}

const allUp = (extra: Record<string, () => Response> = {}) =>
  network({
    [OFFLINE_PATH]: () => own(OFFLINE_HTML),
    "/manifest.webmanifest": () => own("{}"),
    "/icon.svg": () => own("<svg/>"),
    "/icons/icon-192.png": () => own("png"),
    "/icons/icon-512.png": () => own("png"),
    "/icons/icon-maskable-512.png": () => own("png"),
    "/icons/apple-touch-icon.png": () => own("png"),
    ...Object.fromEntries(OFFLINE_ASSETS.map((path) => [path, () => own(`file ${path}`)])),
    ...extra,
  });

function boot({ href = `${ORIGIN}/sw.js`, fetch = network({}) }: { href?: string; fetch?: ReturnType<typeof network> } = {}) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const storage = new FakeCacheStorage();
  const self = {
    location: new URL(href),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
  };
  const exported = "{ classifyRequest, staticAssetsIn, cacheNameFor, CACHE_NAME, OFFLINE_URL, PRECACHE_URLS }";
  const internals = new Function("self", "caches", "fetch", `${SOURCE}\nreturn ${exported};`)(
    self,
    storage,
    fetch,
  ) as Internals;

  /** Fires `install` or `activate` and waits for what the worker asked to wait for. */
  async function lifecycle(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    listeners[type]({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }

  /** Fires `fetch`. `answer` stays undefined when the worker leaves the request alone. */
  function request(method: string, url: string, mode = "cors") {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.fetch({
      request: { method, url: hrefOf(url), mode },
      respondWith: (response: Promise<Response>) => {
        answer = response;
      },
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
    });
    return { answer, settled: () => Promise.all(pending) };
  }

  const cache = () => storage.open(internals.CACHE_NAME);
  return { ...internals, self, storage, fetch, lifecycle, request, cache };
}

describe("classifyRequest", () => {
  const { classifyRequest } = boot();
  const kind = (method: string, url: string, mode = "cors") => classifyRequest({ method, url: hrefOf(url), mode }, ORIGIN);

  it.each([
    ["/_next/static/chunks/main.js", "no-cors"],
    ["/_next/static/media/font.woff2", "cors"],
    ["/icons/icon-192.png", "no-cors"],
    ["/sprites/boss-idle.png", "no-cors"],
    ["/manifest.webmanifest", "cors"],
    ["/icon.svg", "no-cors"],
    // Opened as a page of its own: still a static file.
    ["/_next/static/chunks/main.js", "navigate"],
  ])("answers %s (%s) from the cache first", (url, mode) => {
    expect(kind("GET", url, mode)).toBe("static");
  });

  it.each(["/", "/?code=abc123", "/offline", "/preview", "/una-pagina-que-no-existe"])(
    "treats opening %s as a navigation",
    (url) => {
      expect(kind("GET", url, "navigate")).toBe("navigate");
    },
  );

  it.each(["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])("never touches a %s", (method) => {
    expect(kind(method, "/", "navigate")).toBe("ignore");
    expect(kind(method, "/_next/static/chunks/main.js")).toBe("ignore");
    expect(kind(method, "/api/scan-tasks")).toBe("ignore");
    expect(kind(method, "https://abc.supabase.co/rest/v1/cells")).toBe("ignore");
  });

  it.each([
    ["https://abc.supabase.co/rest/v1/cells?select=*", "cors"],
    ["https://abc.supabase.co/auth/v1/user", "cors"],
    ["https://abc.supabase.co/auth/v1/authorize?provider=google", "navigate"],
    ["https://accounts.google.com/o/oauth2/v2/auth", "navigate"],
    ["https://fonts.gstatic.com/s/font.woff2", "cors"],
    // Looks like one of ours, on someone else's server.
    ["https://example.com/_next/static/chunks/main.js", "no-cors"],
    ["https://example.com/", "navigate"],
    // Same name, another scheme or port: another origin.
    ["http://gridmind.test/", "navigate"],
    ["https://gridmind.test:8443/icons/icon-192.png", "no-cors"],
  ])("never touches another origin: %s (%s)", (url, mode) => {
    expect(kind("GET", url, mode)).toBe("ignore");
  });

  it.each([
    ["/api/scan-tasks", "cors"],
    ["/api/order-day", "cors"],
    ["/api", "cors"],
    ["/api/anything/else?x=1", "navigate"],
    ["/auth/callback?code=abc123", "navigate"],
    ["/auth", "navigate"],
    ["/auth/v1/token", "cors"],
    // The address the browser really asks for, once the dots are resolved.
    ["/_next/static/../../api/scan-tasks", "cors"],
    ["/icons/%2e%2e/auth/callback", "navigate"],
  ])("never touches %s (%s)", (url, mode) => {
    expect(kind("GET", url, mode)).toBe("ignore");
  });

  it.each([
    ["/?_rsc=1a2b3", "cors"],
    ["/offline", "cors"],
    ["/favicon.ico", "no-cors"],
    ["/favicon.ico?favicon.0b3bf435.ico", "no-cors"],
    ["/sw.js", "same-origin"],
    ["/_next/image?url=%2Ficons%2Ficon-192.png&w=64&q=75", "no-cors"],
    ["/_next/data/build/index.json", "cors"],
    // Not under the prefix, only alike.
    ["/iconset/logo.png", "no-cors"],
    ["/apiary", "cors"],
  ])("leaves the app's other requests to the network: %s (%s)", (url, mode) => {
    expect(kind("GET", url, mode)).toBe("ignore");
  });

  it("opening a page whose name only starts like /api or /auth is still a navigation", () => {
    expect(kind("GET", "/apiary", "navigate")).toBe("navigate");
    expect(kind("GET", "/authors", "navigate")).toBe("navigate");
  });

  it("ignores what is not an address", () => {
    expect(classifyRequest({ method: "GET", url: "no es una dirección", mode: "navigate" }, ORIGIN)).toBe("ignore");
  });
});

describe("the worker's names", () => {
  it("shows the page the app lets through without a session", () => {
    expect(boot().OFFLINE_URL).toBe(OFFLINE_PATH);
  });

  it("names its cache with the version alone when it is registered as /sw.js", () => {
    expect(boot().CACHE_NAME).toBe("gridmind-static-v1");
  });

  it("adds the build it was registered for", () => {
    expect(boot({ href: `${ORIGIN}/sw.js?build=3f9c2ab41d07` }).CACHE_NAME).toBe("gridmind-static-v1-3f9c2ab41d07");
    expect(boot({ href: `${ORIGIN}/sw.js?build=mjx4k2p1` }).CACHE_NAME).toBe("gridmind-static-v1-mjx4k2p1");
  });

  it.each(["", "a b", "../otra", "a/b", "x".repeat(41), "<script>"])("ignores the build id %j", (build) => {
    const { cacheNameFor } = boot();
    expect(cacheNameFor(`${ORIGIN}/sw.js?build=${encodeURIComponent(build)}`)).toBe("gridmind-static-v1");
    expect(cacheNameFor("no es una dirección")).toBe("gridmind-static-v1");
  });

  it("always starts with the prefix the app looks for to clean up", () => {
    expect(boot().CACHE_NAME.startsWith(SERVICE_WORKER_CACHE_PREFIX)).toBe(true);
    expect(boot({ href: `${ORIGIN}/sw.js?build=abc` }).CACHE_NAME.startsWith(SERVICE_WORKER_CACHE_PREFIX)).toBe(true);
  });
});

describe("staticAssetsIn", () => {
  it("finds each file once, in tags and inside the page's inline data", () => {
    expect(boot().staticAssetsIn(OFFLINE_HTML)).toEqual(OFFLINE_ASSETS);
  });

  it("keeps a query string and stops at the end of the address", () => {
    const html = `<script src="/_next/static/chunks/a.js?dpl=dpl_1"></script><style>@font-face{src:url(/_next/static/media/f.woff2)}</style>`;
    expect(boot().staticAssetsIn(html)).toEqual(["/_next/static/chunks/a.js?dpl=dpl_1", "/_next/static/media/f.woff2"]);
  });

  it("finds nothing in a page without them", () => {
    expect(boot().staticAssetsIn("<html><body>Hola</body></html>")).toEqual([]);
  });
});

describe("install", () => {
  it("saves the offline page, the files it needs, the manifest and the icons, then takes over", async () => {
    const worker = boot({ fetch: allUp() });
    await worker.lifecycle("install");
    const cache = await worker.cache();
    expect(cache.paths.sort()).toEqual([OFFLINE_PATH, ...worker.PRECACHE_URLS, ...OFFLINE_ASSETS].sort());
    expect(await (await cache.match(OFFLINE_PATH))!.text()).toBe(OFFLINE_HTML);
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("asks the server for the offline page instead of trusting the browser's copy", async () => {
    const worker = boot({ fetch: allUp() });
    await worker.lifecycle("install");
    expect(worker.fetch).toHaveBeenCalledWith(OFFLINE_PATH, { cache: "no-cache" });
  });

  it.each([
    ["the network fails", () => network({})],
    ["the page is missing", () => allUp({ [OFFLINE_PATH]: () => own("no", { status: 404 }) })],
    ["the server fails", () => allUp({ [OFFLINE_PATH]: () => own("no", { status: 500 }) })],
    [
      "the page is a redirect",
      () => allUp({ [OFFLINE_PATH]: () => Object.defineProperty(own("x"), "redirected", { value: true }) }),
    ],
  ])("fails, saves nothing and doesn't take over when %s", async (_, fetch) => {
    const worker = boot({ fetch: fetch() });
    await expect(worker.lifecycle("install")).rejects.toThrow();
    expect((await worker.cache()).paths).toEqual([]);
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
  });

  it("goes on without the files that fail or are missing", async () => {
    const fetch = allUp({
      "/icons/icon-512.png": () => own("no", { status: 404 }),
      "/_next/static/chunks/page.js": () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const worker = boot({ fetch });
    await worker.lifecycle("install");
    const { paths } = await worker.cache();
    expect(paths).toContain(OFFLINE_PATH);
    expect(paths).toContain("/_next/static/chunks/styles.css");
    expect(paths).not.toContain("/icons/icon-512.png");
    expect(paths).not.toContain("/_next/static/chunks/page.js");
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1);
  });
});

describe("activate", () => {
  it("deletes the caches of other versions and builds, and nothing else", async () => {
    const worker = boot({ href: `${ORIGIN}/sw.js?build=nuevo` });
    for (const name of ["gridmind-static-v1", "gridmind-static-v1-viejo", "gridmind-static-v0", "otra-app-v1", worker.CACHE_NAME]) {
      await worker.storage.open(name);
    }
    await worker.lifecycle("activate");
    expect((await worker.storage.keys()).sort()).toEqual(["gridmind-static-v1-nuevo", "otra-app-v1"]);
  });

  it("takes control of the pages already open", async () => {
    const worker = boot();
    await worker.lifecycle("activate");
    expect(worker.self.clients.claim).toHaveBeenCalledTimes(1);
  });
});

describe("fetch: what it leaves alone", () => {
  it.each([
    ["POST", "/api/scan-tasks", "cors"],
    ["POST", "/api/order-day", "cors"],
    ["GET", "/api/scan-tasks", "cors"],
    ["GET", "/auth/callback?code=abc123", "navigate"],
    ["GET", "https://abc.supabase.co/rest/v1/cells?select=*", "cors"],
    ["POST", "https://abc.supabase.co/rest/v1/rpc/save_cell_items", "cors"],
    ["PATCH", "https://abc.supabase.co/rest/v1/tracks?id=eq.1", "cors"],
    ["DELETE", "https://abc.supabase.co/rest/v1/tracks?id=eq.1", "cors"],
    ["POST", "https://abc.supabase.co/auth/v1/token?grant_type=pkce", "cors"],
    ["GET", "https://accounts.google.com/o/oauth2/v2/auth", "navigate"],
    ["GET", "/?_rsc=1a2b3", "cors"],
    ["POST", "/", "navigate"],
  ])("%s %s (%s): no answer of its own, no fetch, nothing saved", async (method, url, mode) => {
    const worker = boot({ fetch: allUp() });
    const { answer } = worker.request(method, url, mode);
    expect(answer).toBeUndefined();
    expect(worker.fetch).not.toHaveBeenCalled();
    expect((await worker.cache()).paths).toEqual([]);
  });
});

describe("fetch: static files", () => {
  const FILE = "/_next/static/chunks/app.js";

  it("downloads a file once, saves it and answers from the cache after that", async () => {
    const worker = boot({ fetch: network({ [FILE]: () => own("code") }) });
    const first = worker.request("GET", FILE, "no-cors");
    expect(await (await first.answer!).text()).toBe("code");
    await first.settled();
    expect((await worker.cache()).paths).toEqual([FILE]);

    const second = worker.request("GET", FILE, "no-cors");
    expect(await (await second.answer!).text()).toBe("code");
    expect(worker.fetch).toHaveBeenCalledTimes(1);
  });

  it("answers from the cache with no network at all", async () => {
    const worker = boot({ fetch: network({}) });
    await (await worker.cache()).put("/sprites/boss-idle.png", own("sprite"));
    const { answer } = worker.request("GET", "/sprites/boss-idle.png", "no-cors");
    expect(await (await answer!).text()).toBe("sprite");
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing file", () => own("no", { status: 404 })],
    ["a server error", () => own("no", { status: 500 })],
    ["part of a file", () => own("par", { status: 206 })],
    ["an empty answer", () => own(null, { status: 204 })],
    ["an answer that is not the app's own", () => new Response("code")],
    ["a failed answer", () => Response.error()],
  ])("passes on %s without saving it", async (_, answerWith) => {
    const worker = boot({ fetch: network({ [FILE]: answerWith }) });
    const sent = answerWith();
    const { answer, settled } = worker.request("GET", FILE, "no-cors");
    expect((await answer!).status).toBe(sent.status);
    await settled();
    expect((await worker.cache()).paths).toEqual([]);
  });

  it("fails like the network does when the file is neither saved nor reachable", async () => {
    const worker = boot({ fetch: network({}) });
    await expect(worker.request("GET", FILE, "no-cors").answer).rejects.toThrow("Failed to fetch");
  });

  it("still answers when the file can't be saved", async () => {
    const worker = boot({ fetch: network({ [FILE]: () => own("code") }) });
    (await worker.cache()).put.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const { answer, settled } = worker.request("GET", FILE, "no-cors");
    expect(await (await answer!).text()).toBe("code");
    await expect(settled()).resolves.toBeDefined();
  });
});

describe("fetch: opening a page", () => {
  it("answers with what the network says and saves nothing", async () => {
    const worker = boot({ fetch: network({ "/": () => own("<html>app</html>") }) });
    const { answer, settled } = worker.request("GET", "/", "navigate");
    expect(await (await answer!).text()).toBe("<html>app</html>");
    await settled();
    expect((await worker.cache()).paths).toEqual([]);
  });

  it("passes on an error the server answered: that is not a missing connection", async () => {
    const worker = boot({ fetch: allUp({ "/": () => own("boom", { status: 500 }) }) });
    await worker.lifecycle("install");
    const response = await worker.request("GET", "/", "navigate").answer!;
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("boom");
  });

  it("sends to the offline page when the network fails", async () => {
    const worker = boot({ fetch: allUp() });
    await worker.lifecycle("install");
    worker.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    for (const url of ["/", "/?code=abc123", "/una-pagina"]) {
      const response = await worker.request("GET", url, "navigate").answer!;
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`${ORIGIN}${OFFLINE_PATH}`);
    }
  });

  it("shows the saved offline page at its own address, without redirecting again", async () => {
    const worker = boot({ fetch: allUp() });
    await worker.lifecycle("install");
    worker.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const response = await worker.request("GET", OFFLINE_PATH, "navigate").answer!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(OFFLINE_HTML);
  });

  it("prefers the server's offline page when there is a connection", async () => {
    const worker = boot({ fetch: allUp() });
    await worker.lifecycle("install");
    worker.fetch.mockResolvedValue(own("<html>la de ahora</html>"));
    const response = await worker.request("GET", OFFLINE_PATH, "navigate").answer!;
    expect(await response.text()).toBe("<html>la de ahora</html>");
  });

  it("fails like the network does when the offline page was never saved", async () => {
    const worker = boot({ fetch: network({}) });
    await expect(worker.request("GET", "/", "navigate").answer).rejects.toThrow("Failed to fetch");
  });
});
