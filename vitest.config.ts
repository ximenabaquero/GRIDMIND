import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Mirrors tsconfig.json `"paths": { "@/*": ["./*"] }`: "@/app/lib/types" → <repo>/app/lib/types.
// The regex only matches "@/", so scoped packages such as "@supabase/ssr" are untouched.
const repoRoot = fileURLToPath(new URL("./", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: repoRoot }],
  },
  test: {
    environment: "node",
    include: ["app/**/*.test.{ts,tsx}"],
    // The date helpers read local time. Pin the time zone so the suite gives the same
    // result on this machine (UTC-5) and on GitHub runners (UTC). Bogotá is UTC-5 all
    // year (no DST), which makes "20:30 local is already tomorrow in UTC" reproducible.
    env: { TZ: "America/Bogota" },
  },
});
