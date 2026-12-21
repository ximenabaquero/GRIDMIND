import { afterEach, describe, expect, it, vi } from "vitest";
import type { BossResult } from "@/app/lib/types";
import { offsetWeek } from "@/app/lib/types";
import {
  BOSS_HISTORY_MAX_WEEKS,
  LEGACY_BOSS_RESULT_PREFIX,
  computeBossPct,
  computeBossWeek,
  getLocalWeekBounds,
  isSettledBossWeek,
  isTrackInBossWeek,
  markBossResultsSeenUpTo,
  pickBossResultToShow,
  removeLegacyBossResults,
  resolveBossWeek,
  resolveBossWeeks,
  selectWeeksToResolve,
  getBossHistoryFirstWeek,
  type BossTrack,
  type DoneCellRef,
} from "@/app/lib/bossResults";

// The suite runs in America/Bogota (UTC-5 all year, see vitest.config.ts): weeks are LOCAL.
// 2026-W50 = Mon 7 … Sun 13 Dec 2026 · 2026-W51 = 14 … 20 Dec · 2026-W53 = 28 Dec … 3 Jan 2027.
const at = (iso: string) => new Date(iso).getTime();
const LONG_AGO = at("2026-01-05T09:00:00-05:00"); // a Monday in 2026-W02

function track(id: string, weeklyTarget: number, extra: Partial<BossTrack> = {}): BossTrack {
  return { id, weeklyTarget, createdAt: LONG_AGO, archivedAt: null, ...extra };
}

/** `n` done cells of a track in a week. */
function done(trackId: string, weekId: string, n: number): DoneCellRef[] {
  return Array.from({ length: n }, () => ({ trackId, weekId }));
}

function stored(weekId: string, seenAt: number | null = null): BossResult {
  return { weekId, pct: 80, tier: "wounded", doneCells: 8, totalTarget: 10, resolvedAt: 1, seenAt };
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

describe("getLocalWeekBounds", () => {
  it("goes from local Monday 00:00 to the next local Monday 00:00", () => {
    expect(getLocalWeekBounds("2026-W50")).toEqual({
      startMs: at("2026-12-07T00:00:00-05:00"),
      endMs: at("2026-12-14T00:00:00-05:00"),
    });
  });

  it("crosses the year with 2026-W53", () => {
    expect(getLocalWeekBounds("2026-W53")).toEqual({
      startMs: at("2026-12-28T00:00:00-05:00"),
      endMs: at("2027-01-04T00:00:00-05:00"),
    });
  });
});

describe("computeBossPct (the formula: Math.round(100 × done / target))", () => {
  it.each([
    [18, 20, 90],
    [1, 3, 33],
    [2, 3, 67],
    [139, 200, 70], // 69.5 rounds up
    [5, 3, 167], // bonus cells: past 100
    [0, 20, 0],
  ])("%i/%i → %i", (doneCells, totalTarget, pct) => {
    expect(computeBossPct(doneCells, totalTarget)).toBe(pct);
  });
});

describe("computeBossWeek", () => {
  const W50 = "2026-W50";

  it("returns null for a week with no tracks", () => {
    expect(computeBossWeek(W50, [], done("a", W50, 3))).toBeNull();
  });

  it("returns null when every track was created after the week", () => {
    const later = track("a", 5, { createdAt: at("2026-12-15T10:00:00-05:00") });
    expect(computeBossWeek(W50, [later], [])).toBeNull();
  });

  it("sums the targets and counts the done cells of the week only, bonus cells included", () => {
    const tracks = [track("guitar", 7), track("gym", 5), track("read", 3)];
    const cells = [
      ...done("guitar", W50, 6),
      ...done("gym", W50, 5),
      ...done("read", W50, 4), // one bonus cell past its target of 3
      ...done("guitar", "2026-W49", 7), // another week: ignored
      ...done("deleted-track", W50, 2), // no such track: ignored
    ];
    expect(computeBossWeek(W50, tracks, cells)).toEqual({
      weekId: W50,
      pct: 100, // 15/15
      tier: "victory",
      doneCells: 15,
      totalTarget: 15,
    });
  });

  describe("tracks created or archived during the week", () => {
    it("counts a track created mid-week with its whole target", () => {
      const tracks = [track("old", 5), track("new", 5, { createdAt: at("2026-12-10T12:00:00-05:00") })];
      const cells = [...done("old", W50, 5), ...done("new", W50, 2)];
      expect(computeBossWeek(W50, tracks, cells)).toMatchObject({ doneCells: 7, totalTarget: 10, pct: 70, tier: "wounded" });
    });

    it("uses the LOCAL end of the week: Sunday 23:30 local is still that week, Monday 00:00 is not", () => {
      // Sunday 23:30 in Bogotá is already Monday 04:30 in UTC.
      const sundayNight = track("a", 4, { createdAt: at("2026-12-13T23:30:00-05:00") });
      const mondayMidnight = track("b", 4, { createdAt: at("2026-12-14T00:00:00-05:00") });
      expect(isTrackInBossWeek(sundayNight, W50)).toBe(true);
      expect(isTrackInBossWeek(mondayMidnight, W50)).toBe(false);
      expect(computeBossWeek(W50, [sundayNight, mondayMidnight], [])).toMatchObject({ totalTarget: 4 });
    });

    it("leaves out a track archived mid-week: neither its target nor its done cells count", () => {
      const tracks = [track("kept", 5), track("dropped", 5, { archivedAt: at("2026-12-09T18:00:00-05:00") })];
      const cells = [...done("kept", W50, 4), ...done("dropped", W50, 2)];
      expect(computeBossWeek(W50, tracks, cells)).toMatchObject({ doneCells: 4, totalTarget: 5, pct: 80, tier: "wounded" });
    });

    it("counts a track archived when the week had already ended (or exactly at its end)", () => {
      const atTheEnd = track("a", 5, { archivedAt: at("2026-12-14T00:00:00-05:00") });
      const later = track("b", 5, { archivedAt: at("2026-12-16T09:00:00-05:00") });
      const cells = [...done("a", W50, 5), ...done("b", W50, 5)];
      expect(computeBossWeek(W50, [atTheEnd, later], cells)).toMatchObject({ doneCells: 10, totalTarget: 10, tier: "victory" });
    });

    it("leaves out a track archived before the week began", () => {
      const gone = track("gone", 5, { archivedAt: at("2026-11-20T10:00:00-05:00") });
      expect(computeBossWeek(W50, [gone, track("a", 3)], done("a", W50, 3))).toMatchObject({ totalTarget: 3, pct: 100 });
    });
  });

  describe("tiers at the exact thresholds (getBossTier: ≥100 victory · ≥70 wounded)", () => {
    it.each([
      [10, 10, 100, "victory"],
      [11, 10, 110, "victory"],
      [9, 10, 90, "wounded"],
      [7, 10, 70, "wounded"],
      [6, 10, 60, "defeat"],
      [0, 10, 0, "defeat"],
      [199, 200, 100, "victory"], // 99.5 rounds to 100
      [198, 200, 99, "wounded"],
      [139, 200, 70, "wounded"], // 69.5 rounds to 70
      [138, 200, 69, "defeat"],
    ] as const)("%i/%i → %i%% %s", (doneCells, target, pct, tier) => {
      const result = computeBossWeek(W50, [track("a", target)], done("a", W50, doneCells));
      expect(result).toMatchObject({ pct, tier });
    });
  });
});

describe("resolveBossWeek", () => {
  const tracks = [track("a", 5)];

  it("never resolves the current week", () => {
    expect(resolveBossWeek("2026-W51", tracks, done("a", "2026-W51", 5), "2026-W51")).toBeNull();
  });

  it("never resolves a future week", () => {
    expect(resolveBossWeek("2026-W52", tracks, [], "2026-W51")).toBeNull();
  });

  it("resolves a week once it has ended", () => {
    expect(resolveBossWeek("2026-W50", tracks, done("a", "2026-W50", 3), "2026-W51")).toMatchObject({
      pct: 60,
      tier: "defeat",
    });
  });

  it("handles the 2026-W53 → 2027-W01 boundary", () => {
    const W53 = "2026-W53";
    // Created on Sunday 3 Jan 2027 at 23:00 local (Monday 04:00 UTC): still part of 2026-W53.
    const lateTrack = track("late", 2, { createdAt: at("2027-01-03T23:00:00-05:00") });
    const cells = [...done("a", W53, 5), ...done("late", W53, 1), ...done("a", "2027-W01", 5)];

    expect(resolveBossWeek(W53, [...tracks, lateTrack], cells, "2026-W53")).toBeNull();
    expect(resolveBossWeek(W53, [...tracks, lateTrack], cells, "2027-W01")).toEqual({
      weekId: W53,
      pct: 86, // 6/7
      tier: "wounded",
      doneCells: 6,
      totalTarget: 7,
    });
    expect(resolveBossWeek("2027-W01", tracks, cells, "2027-W01")).toBeNull();
  });
});

describe("resolveBossWeeks", () => {
  it("leaves out the weeks without a result", () => {
    const tracks = [track("a", 5, { createdAt: at("2026-12-08T10:00:00-05:00") })]; // created in W50
    const results = resolveBossWeeks(
      ["2026-W49", "2026-W50", "2026-W51"],
      tracks,
      done("a", "2026-W50", 5),
      "2026-W51"
    );
    expect(results.map((r) => [r.weekId, r.tier])).toEqual([["2026-W50", "victory"]]);
  });
});

describe("selectWeeksToResolve", () => {
  const today = "2026-W51";
  const createdInW48 = at("2026-11-25T10:00:00-05:00"); // Wednesday of 2026-W48
  const mondayOfW48 = at("2026-11-23T10:00:00-05:00"); // Monday of 2026-W48

  it("returns nothing without tracks", () => {
    expect(selectWeeksToResolve({ todayWeekId: today, tracks: [], resolvedWeekIds: [] })).toEqual([]);
  });

  it("goes from the week of the first track to last week, without the current week", () => {
    const tracks = [track("a", 5, { createdAt: mondayOfW48 }), track("b", 3, { createdAt: at("2026-12-10T10:00:00-05:00") })];
    expect(selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [] })).toEqual([
      "2026-W48",
      "2026-W49",
      "2026-W50",
    ]);
  });

  it("skips the first week when the first track was created after its Monday", () => {
    const tracks = [track("a", 5, { createdAt: createdInW48 }), track("b", 3, { createdAt: at("2026-12-10T10:00:00-05:00") })];
    expect(selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [] })).toEqual(["2026-W49", "2026-W50"]);
  });

  it("never settles a sign-up week that started on Sunday night", () => {
    const tracks = [track("a", 7, { createdAt: at("2026-12-20T21:00:00-05:00") })]; // Sunday of 2026-W51
    expect(selectWeeksToResolve({ todayWeekId: "2026-W52", tracks, resolvedWeekIds: [] })).toEqual([]);
    expect(selectWeeksToResolve({ todayWeekId: "2026-W53", tracks, resolvedWeekIds: [] })).toEqual(["2026-W52"]);
  });

  it("skips the weeks that already have a result", () => {
    const tracks = [track("a", 5, { createdAt: mondayOfW48 })];
    expect(
      selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: ["2026-W49", "2026-W51"] })
    ).toEqual(["2026-W48", "2026-W50"]);
  });

  it("returns nothing when the first track was created this week", () => {
    const tracks = [track("a", 5, { createdAt: at("2026-12-15T10:00:00-05:00") })];
    expect(selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [] })).toEqual([]);
  });

  it("caps the window at BOSS_HISTORY_MAX_WEEKS weeks", () => {
    const tracks = [track("a", 5, { createdAt: at("2024-03-04T10:00:00-05:00") })];
    const weeks = selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [] });
    expect(BOSS_HISTORY_MAX_WEEKS).toBe(52);
    expect(weeks).toHaveLength(52);
    expect(weeks[0]).toBe(offsetWeek(today, -52));
    expect(weeks.at(-1)).toBe("2026-W50");
    expect(selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [], maxWeeks: 2 })).toEqual([
      "2026-W49",
      "2026-W50",
    ]);
  });

  it("skips the weeks in which no track was active (they can never get a result)", () => {
    const tracks = [
      track("old", 5, { createdAt: createdInW48, archivedAt: at("2026-11-26T10:00:00-05:00") }), // only W48, archived mid-week
      track("new", 5, { createdAt: at("2026-12-09T10:00:00-05:00") }), // from W50 on
    ];
    expect(selectWeeksToResolve({ todayWeekId: today, tracks, resolvedWeekIds: [] })).toEqual(["2026-W50"]);
  });

  it("walks across the 2026-W53 → 2027-W01 boundary", () => {
    const tracks = [track("a", 5, { createdAt: at("2026-12-21T10:00:00-05:00") })]; // Monday of 2026-W52
    expect(selectWeeksToResolve({ todayWeekId: "2027-W02", tracks, resolvedWeekIds: [] })).toEqual([
      "2026-W52",
      "2026-W53",
      "2027-W01",
    ]);
    expect(selectWeeksToResolve({ todayWeekId: "2026-W53", tracks, resolvedWeekIds: [] })).toEqual(["2026-W52"]);
  });
});

describe("getBossHistoryFirstWeek", () => {
  it("keeps the week when the first track was created on its Monday (local time)", () => {
    expect(getBossHistoryFirstWeek(at("2026-12-14T00:00:00-05:00"))).toBe("2026-W51");
    expect(getBossHistoryFirstWeek(at("2026-12-14T23:59:00-05:00"))).toBe("2026-W51");
  });

  it("starts the next week when it was created from Tuesday to Sunday", () => {
    expect(getBossHistoryFirstWeek(at("2026-12-15T00:00:00-05:00"))).toBe("2026-W52");
    expect(getBossHistoryFirstWeek(at("2026-12-20T23:59:00-05:00"))).toBe("2026-W52");
  });

  it("crosses the 2026-W53 → 2027-W01 boundary", () => {
    expect(getBossHistoryFirstWeek(at("2026-12-30T10:00:00-05:00"))).toBe("2027-W01");
  });
});

describe("pickBossResultToShow", () => {
  const today = "2026-W51";

  it("shows the newest settled result when it hasn't been seen", () => {
    const results = [stored("2026-W48"), stored("2026-W50"), stored("2026-W49")];
    expect(pickBossResultToShow(results, today)?.weekId).toBe("2026-W50");
  });

  it("shows nothing once the newest result has been seen, even with older unseen ones", () => {
    const results = [stored("2026-W48"), stored("2026-W49"), stored("2026-W50", 123)];
    expect(pickBossResultToShow(results, today)).toBeNull();
  });

  it("ignores rows of the current or a future week", () => {
    const results = [stored("2026-W50", 123), stored("2026-W51"), stored("2026-W52")];
    expect(pickBossResultToShow(results, today)).toBeNull();
  });

  it("shows nothing without results", () => {
    expect(pickBossResultToShow([], today)).toBeNull();
  });

  it("orders 2027-W01 after 2026-W53", () => {
    const results = [stored("2027-W01"), stored("2026-W53")];
    expect(pickBossResultToShow(results, "2027-W02")?.weekId).toBe("2027-W01");
    expect(pickBossResultToShow(results, "2027-W01")?.weekId).toBe("2026-W53");
  });
});

describe("markBossResultsSeenUpTo", () => {
  it("marks the unseen results up to the week, keeps the seen ones and the newer ones as they were", () => {
    const results = {
      "2026-W48": stored("2026-W48", 5),
      "2026-W49": stored("2026-W49"),
      "2026-W50": stored("2026-W50"),
      "2026-W51": stored("2026-W51"),
    };
    const next = markBossResultsSeenUpTo(results, "2026-W50", 99);
    expect(Object.fromEntries(Object.entries(next).map(([w, r]) => [w, r.seenAt]))).toEqual({
      "2026-W48": 5,
      "2026-W49": 99,
      "2026-W50": 99,
      "2026-W51": null,
    });
    expect(results["2026-W50"].seenAt).toBeNull(); // not mutated
  });
});

/** Minimal in-memory localStorage. Like the real Storage, stored keys are the object's own
 *  enumerable properties (removeLegacyBossResults iterates them with Object.keys) and the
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

describe("removeLegacyBossResults", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deletes every old boss_result_* entry, past weeks included, and keeps other keys", () => {
    const storage = createMemoryStorage({
      [`${LEGACY_BOSS_RESULT_PREFIX}2026-W49`]: '{"pct":100}',
      [`${LEGACY_BOSS_RESULT_PREFIX}2026-W50`]: '{"pct":40}',
      [`${LEGACY_BOSS_RESULT_PREFIX}2026-W51`]: '{"pct":10}',
      unrelated_key: "keep me",
    });
    vi.stubGlobal("localStorage", storage);

    removeLegacyBossResults();

    expect(Object.keys(storage)).toEqual(["unrelated_key"]);
    expect(storage.getItem("unrelated_key")).toBe("keep me");
  });

  it("is a no-op when localStorage is undefined (SSR)", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => removeLegacyBossResults()).not.toThrow();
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
    expect(() => removeLegacyBossResults()).not.toThrow();
  });
});
