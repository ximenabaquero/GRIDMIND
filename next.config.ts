import type { NextConfig } from "next";

// One id per build: the commit on Vercel, the time of the build anywhere else. The page
// registers the service worker as /sw.js?build=<id> and the worker names its cache after
// it, so every deploy starts from a clean cache (see public/sw.js).
const buildId = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || Date.now().toString(36);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  async headers() {
    return [
      {
        // The browser must always ask for the worker again: a cached copy would keep
        // an old worker, and its cache, alive after a deploy.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
