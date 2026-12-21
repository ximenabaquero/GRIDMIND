import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOSS_RESULT_PREFIX,
  clearStaleBossResults,
  isSettledBossWeek,
} from "@/app/lib/bossResults";

/** Minimal in-memory localStorage. Like the real Storage, stored keys are the object's own
 *  enumerable properties (clearStaleBossResults iterates them with Object.keys) and the
 *  methods are not. */
function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const storage = { ...initial } as Record<string, string>;
  const methods: Record<string, unknown> = {
    getItem: (key: string) => (Object.hasOwn(storage, key) ? storage[key] : null),
    setItem: (key: string, value: string) => {
      storage[key] = String(value);
    },
    removeItem: (key: string) => {
      delete storage[key];
    },
    clear: () => {
      for (const key of Object.keys(storage)) delete storage[key];
    },
    key: (index: number) => Object.keys(storage)[index] ?? null,
  };
  for (const [name, value] of Object.entries(methods)) {
    Object.defineProperty(storage, name, { value, enumerable: false });
  }
  Object.defineProperty(storage, "length", {
    get: () => Object.keys(storage).length,
    enumerable: false,
  });
  return storage as unknown as Storage;
}

describe("isSettledBossWeek", () => {
  it.each([
    ["2026-W51", "2026-W52", true],
    ["2026-W52", "2026-W52", false],
    ["2026-W53", "2026-W52", false],
    ["2026-W53", "2027-W01", true],
    ["2027-W01", "2026-W53", false],
  ])("week %s with today in %s → %s", (weekId, todayWeekId, expected) => {
    expect(isSettledBossWeek(weekId, todayWeekId)).toBe(expected);
  });

  it("defaults to the local current week", () => {
    vi.useFakeTimers();
    try {
      // Sunday 2027-01-03 20:30 in Bogotá (already Monday 2027-W01 in UTC)
      vi.setSystemTime(new Date("2027-01-04T01:30:00Z"));
      expect(isSettledBossWeek("2026-W53")).toBe(false);
      expect(isSettledBossWeek("2026-W52")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("clearStaleBossResults", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("with localStorage available", () => {
    let storage: Storage;

    beforeEach(() => {
      storage = createMemoryStorage({
        [`${BOSS_RESULT_PREFIX}2026-W51`]: '{"pct":80}',
        [`${BOSS_RESULT_PREFIX}2026-W52`]: '{"pct":10}',
        [`${BOSS_RESULT_PREFIX}2026-W53`]: '{"pct":0}',
        [`${BOSS_RESULT_PREFIX}2027-W01`]: '{"pct":0}',
        unrelated_key: "keep me",
      });
      vi.stubGlobal("localStorage", storage);
    });

    it("removes results of the current and future weeks, keeps ended weeks and other keys", () => {
      clearStaleBossResults("2026-W52");

      expect(Object.keys(storage).sort()).toEqual([`${BOSS_RESULT_PREFIX}2026-W51`, "unrelated_key"]);
      expect(storage.getItem(`${BOSS_RESULT_PREFIX}2026-W51`)).toBe('{"pct":80}');
      expect(storage.getItem("unrelated_key")).toBe("keep me");
    });

    it("keeps 2026-W53 once the current week is 2027-W01", () => {
      clearStaleBossResults("2027-W01");

      expect(Object.keys(storage).sort()).toEqual([
        `${BOSS_RESULT_PREFIX}2026-W51`,
        `${BOSS_RESULT_PREFIX}2026-W52`,
        `${BOSS_RESULT_PREFIX}2026-W53`,
        "unrelated_key",
      ]);
    });
  });

  it("is a no-op when localStorage is undefined (SSR)", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => clearStaleBossResults("2026-W52")).not.toThrow();
  });

  it("is a no-op when localStorage throws (private mode, blocked storage)", () => {
    const blocked = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("SecurityError: access denied");
        },
      }
    );
    vi.stubGlobal("localStorage", blocked);
    expect(() => clearStaleBossResults("2026-W52")).not.toThrow();
  });
});
