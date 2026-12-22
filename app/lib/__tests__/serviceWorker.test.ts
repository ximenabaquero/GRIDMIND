import { afterEach, describe, expect, it, vi } from "vitest";
import { SERVICE_WORKER_PATH, serviceWorkerUrl, setUpServiceWorker } from "@/app/lib/serviceWorker";

const ORIGIN = "https://gridmind.test";

type Slot = "active" | "waiting" | "installing";
const registration = (script: string, slot: Slot = "active") => ({
  [slot]: { scriptURL: script.startsWith("http") ? script : `${ORIGIN}${script}` },
  unregister: vi.fn(async () => true),
});

function browser(registrations: ReturnType<typeof registration>[] = []) {
  const serviceWorker = {
    register: vi.fn(async () => ({})),
    getRegistrations: vi.fn(async () => registrations),
  };
  return { serviceWorker, nav: { serviceWorker: serviceWorker as unknown as ServiceWorkerContainer } };
}

function cachesNamed(...names: string[]) {
  const left = new Set(names);
  const storage = { keys: vi.fn(async () => [...left]), delete: vi.fn(async (name: string) => left.delete(name)) };
  return { left, cacheStorage: storage as unknown as CacheStorage };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("serviceWorkerUrl", () => {
  it("is the plain file without a build id", () => {
    expect(serviceWorkerUrl(undefined)).toBe("/sw.js");
    expect(serviceWorkerUrl("")).toBe("/sw.js");
  });

  it("carries the build id", () => {
    expect(serviceWorkerUrl("3f9c2ab41d07")).toBe("/sw.js?build=3f9c2ab41d07");
    expect(serviceWorkerUrl("mjx4k2p1")).toBe("/sw.js?build=mjx4k2p1");
  });

  it.each(["a b", "a&b=c", "../x", "a#b", "x".repeat(41)])("drops the id %j, which the worker would not accept", (id) => {
    expect(serviceWorkerUrl(id)).toBe("/sw.js");
  });
});

describe("setUpServiceWorker in a production build", () => {
  it("registers /sw.js for the whole app, never read from the browser's HTTP cache", async () => {
    const { serviceWorker, nav } = browser();
    await setUpServiceWorker({ production: true, buildId: "3f9c2ab41d07", nav });
    expect(serviceWorker.register).toHaveBeenCalledTimes(1);
    expect(serviceWorker.register).toHaveBeenCalledWith("/sw.js?build=3f9c2ab41d07", { scope: "/", updateViaCache: "none" });
  });

  it("registers the plain file when the build has no id", async () => {
    const { serviceWorker, nav } = browser();
    await setUpServiceWorker({ production: true, buildId: undefined, nav });
    expect(serviceWorker.register).toHaveBeenCalledWith(SERVICE_WORKER_PATH, { scope: "/", updateViaCache: "none" });
  });

  it("removes nothing", async () => {
    const old = registration("/sw.js?build=viejo");
    const { serviceWorker, nav } = browser([old]);
    const { left, cacheStorage } = cachesNamed("gridmind-static-v1-viejo");
    await setUpServiceWorker({ production: true, buildId: "nuevo", nav, cacheStorage });
    expect(serviceWorker.getRegistrations).not.toHaveBeenCalled();
    expect(old.unregister).not.toHaveBeenCalled();
    expect([...left]).toEqual(["gridmind-static-v1-viejo"]);
  });

  it("stays silent when the browser refuses the worker", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { serviceWorker, nav } = browser();
    serviceWorker.register.mockRejectedValue(new DOMException("blocked", "SecurityError"));
    await expect(setUpServiceWorker({ production: true, nav })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("setUpServiceWorker outside production", () => {
  it("never registers the worker", async () => {
    const { serviceWorker, nav } = browser();
    await setUpServiceWorker({ production: false, buildId: "3f9c2ab41d07", nav });
    expect(serviceWorker.register).not.toHaveBeenCalled();
  });

  it("is what a test run or `next dev` gets by default", async () => {
    const { serviceWorker, nav } = browser();
    await setUpServiceWorker({ nav });
    expect(serviceWorker.register).not.toHaveBeenCalled();
  });

  it("takes away the worker a production build left on the same address, whatever its state", async () => {
    const ours = [
      registration("/sw.js"),
      registration("/sw.js?build=viejo", "waiting"),
      registration("/sw.js?build=otro", "installing"),
    ];
    const { nav } = browser(ours);
    await setUpServiceWorker({ production: false, nav });
    for (const each of ours) expect(each.unregister).toHaveBeenCalledTimes(1);
  });

  it("leaves a worker that isn't GridMind's", async () => {
    const others = [registration("/firebase-messaging-sw.js"), registration("/app/sw.js"), registration("/sw.json")];
    const { nav } = browser(others);
    await setUpServiceWorker({ production: false, nav });
    for (const each of others) expect(each.unregister).not.toHaveBeenCalled();
  });

  it("deletes the worker's caches and no other", async () => {
    const { nav } = browser([registration("/sw.js")]);
    const { left, cacheStorage } = cachesNamed("gridmind-static-v1", "gridmind-static-v1-viejo", "otra-app-v1");
    await setUpServiceWorker({ production: false, nav, cacheStorage });
    expect([...left]).toEqual(["otra-app-v1"]);
  });

  it("stays silent when the browser doesn't let it look", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { serviceWorker, nav } = browser();
    serviceWorker.getRegistrations.mockRejectedValue(new DOMException("blocked", "SecurityError"));
    await expect(setUpServiceWorker({ production: false, nav })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("setUpServiceWorker without service workers", () => {
  it.each([true, false])("does nothing in a browser that has none (production: %s)", async (production) => {
    await expect(setUpServiceWorker({ production, nav: {} })).resolves.toBeUndefined();
  });

  it("does nothing where there is no browser at all", async () => {
    await expect(setUpServiceWorker({ production: true })).resolves.toBeUndefined();
  });
});
