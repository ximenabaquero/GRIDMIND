import { afterEach, describe, expect, it, vi } from "vitest";
import { serviceWorkerUrl } from "@/app/lib/serviceWorker";

async function loadConfig() {
  vi.resetModules();
  return (await import("@/next.config")).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("next.config: the service worker file", () => {
  it("is never kept by the browser or a proxy", async () => {
    const config = await loadConfig();
    const rules = await config.headers!();
    const rule = rules.find((each) => each.source === "/sw.js");
    expect(rule?.headers).toEqual([{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }]);
  });

  it("sets headers for that file only", async () => {
    const config = await loadConfig();
    expect((await config.headers!()).map((each) => each.source)).toEqual(["/sw.js"]);
  });
});

describe("next.config: the build id", () => {
  it("is the commit on Vercel", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "3f9c2ab41d07e5a6b7c8d9e0f1a2b3c4d5e6f7a8");
    const config = await loadConfig();
    expect(config.env).toEqual({ NEXT_PUBLIC_BUILD_ID: "3f9c2ab41d07" });
  });

  it("is made up for each build anywhere else, in a form the worker's address accepts", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    const id = (await loadConfig()).env?.NEXT_PUBLIC_BUILD_ID;
    expect(id).toMatch(/^[a-z0-9]{6,12}$/);
    expect(serviceWorkerUrl(id)).toBe(`/sw.js?build=${id}`);
  });
});
