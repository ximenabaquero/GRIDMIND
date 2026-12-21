import { describe, expect, it } from "vitest";
import {
  applyCellsToDoneIndex,
  computeStreak,
  computeStreaks,
  indexDoneCells,
  STREAK_MAX_WEEKS,
  streakWindowStart,
} from "@/app/lib/streaks";
import { offsetWeek, type Cell, type CellStatus } from "@/app/lib/types";

const TRACK = "trk";

const cell = (weekId: string, dayIndex: number, status: CellStatus): Cell => ({
  id: `${TRACK}_${weekId}_${dayIndex}`,
  trackId: TRACK,
  weekId,
  dayIndex,
  status,
});

/** Done cells per week, e.g. `{ "2026-W50": 3 }` → 3 done cells in 2026-W50 (days 0, 1, 2). */
function history(doneByWeek: Record<string, number>): Cell[] {
  return Object.entries(doneByWeek).flatMap(([weekId, n]) =>
    Array.from({ length: n }, (_, dayIndex) => cell(weekId, dayIndex, "done"))
  );
}

const TARGET = 3;
const CURRENT = "2026-W52";

describe("computeStreak", () => {
  describe("guards", () => {
    it("is 0 with no cells", () => {
      expect(computeStreak([], TARGET, CURRENT)).toBe(0);
    });

    it("is 0 when the weekly target is 0 or negative, whatever the history", () => {
      const cells = history({ "2026-W50": 3, "2026-W51": 3, "2026-W52": 3 });
      expect(computeStreak(cells, 0, CURRENT)).toBe(0);
      expect(computeStreak(cells, -1, CURRENT)).toBe(0);
    });
  });

  describe("consecutive weeks", () => {
    it("counts consecutive finished weeks that met the target", () => {
      const cells = history({ "2026-W49": 3, "2026-W50": 3, "2026-W51": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(3);
    });

    it("counts weeks above the target as met", () => {
      const cells = history({ "2026-W50": 5, "2026-W51": 7 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(2);
    });

    it("only counts done cells (in-progress, empty and ghost don't count)", () => {
      // 2 done + 3 other statuses in 2026-W51: below the target of 3
      const statuses: CellStatus[] = ["done", "done", "in-progress", "ghost", "empty"];
      const cells = statuses.map((status, dayIndex) => cell("2026-W51", dayIndex, status));
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(0);
    });

    it("ignores cells of weeks after the current one", () => {
      const cells = history({ "2026-W51": 3, "2027-W01": 3, "2027-W02": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(1);
    });
  });

  describe("breaks", () => {
    it("breaks when the last finished week has no data at all", () => {
      // W51 is missing: the streak of W49–W50 is already lost
      const cells = history({ "2026-W49": 3, "2026-W50": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(0);
    });

    it("stops at an empty week in the middle and ignores everything before it", () => {
      // W47 W48 ✓ · W49 empty · W50 W51 ✓
      const cells = history({ "2026-W47": 3, "2026-W48": 3, "2026-W50": 3, "2026-W51": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(2);
    });

    it("stops at a week that has cells but stayed below the target", () => {
      const cells = history({ "2026-W49": 3, "2026-W50": 2, "2026-W51": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(1);
    });
  });

  describe("current week", () => {
    it("adds the current week once it has met the target", () => {
      const cells = history({ "2026-W50": 3, "2026-W51": 3, "2026-W52": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(3);
    });

    it("does not break the streak while the current week is still in progress", () => {
      const cells = history({ "2026-W50": 3, "2026-W51": 3, "2026-W52": 1 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(2);
    });

    it("does not break the streak when the current week has no cells yet", () => {
      const cells = history({ "2026-W50": 3, "2026-W51": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(2);
    });

    it("is 1 when only the current week has met the target", () => {
      const cells = history({ "2026-W52": 3 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(1);
    });

    it("counts the current week even if the previous one was missed", () => {
      const cells = history({ "2026-W49": 3, "2026-W50": 3, "2026-W52": 4 });
      expect(computeStreak(cells, TARGET, CURRENT)).toBe(1);
    });
  });

  describe("across the 2026-W53 year boundary", () => {
    it("walks back from 2027 through 2026-W53 without skipping it", () => {
      const cells = history({ "2026-W51": 3, "2026-W52": 3, "2026-W53": 3, "2027-W01": 3 });
      expect(computeStreak(cells, TARGET, "2027-W02")).toBe(4);
    });

    it("treats a missed 2026-W53 as a real gap", () => {
      // A walk that jumped 2027-W01 → 2026-W52 would wrongly report 3
      const cells = history({ "2026-W51": 3, "2026-W52": 3, "2027-W01": 3 });
      expect(computeStreak(cells, TARGET, "2027-W02")).toBe(1);
    });

    it("counts 2027-W01 as the current week right after 2026-W53", () => {
      const cells = history({ "2026-W52": 3, "2026-W53": 3, "2027-W01": 3 });
      expect(computeStreak(cells, TARGET, "2027-W01")).toBe(3);
    });
  });

  it("caps the backward walk at 52 finished weeks (current behaviour)", () => {
    // 60 consecutive finished weeks before the current one, plus the current week met
    const doneByWeek: Record<string, number> = { [CURRENT]: 3 };
    for (let i = 1; i <= 60; i++) doneByWeek[offsetWeek(CURRENT, -i)] = 3;
    expect(computeStreak(history(doneByWeek), TARGET, CURRENT)).toBe(53);
  });
});

describe("streakWindowStart", () => {
  it("is 52 weeks before the current week, across years and 2026-W53", () => {
    expect(STREAK_MAX_WEEKS).toBe(52);
    expect(streakWindowStart("2026-W52")).toBe("2025-W52");
    expect(streakWindowStart("2027-W02")).toBe("2026-W03");
  });

  it("drops no week that can count: history before it never changes a streak", () => {
    // 60 consecutive finished weeks met + the current week met (the 52-week cap test above)
    const doneByWeek: Record<string, number> = { [CURRENT]: 3 };
    for (let i = 1; i <= 60; i++) doneByWeek[offsetWeek(CURRENT, -i)] = 3;
    const all = history(doneByWeek);
    const start = streakWindowStart(CURRENT);
    const windowed = all.filter((c) => c.weekId >= start); // the query's gte("week_id", start)
    expect(windowed.length).toBeLessThan(all.length);
    expect(computeStreak(windowed, TARGET, CURRENT)).toBe(computeStreak(all, TARGET, CURRENT));
  });
});

describe("computeStreaks (one history for every track)", () => {
  const OTHER = "trk2";
  const mixed: Cell[] = [
    ...history({ "2026-W49": 3, "2026-W50": 3, "2026-W51": 3, "2026-W52": 1 }),
    // another track: 2 per week, target 2; W50 below it
    ...["2026-W48", "2026-W49", "2026-W51"].flatMap((weekId) =>
      [0, 1].map((dayIndex): Cell => ({ id: `${OTHER}_${weekId}_${dayIndex}`, trackId: OTHER, weekId, dayIndex, status: "done" }))
    ),
    { id: `${OTHER}_2026-W50_0`, trackId: OTHER, weekId: "2026-W50", dayIndex: 0, status: "done" },
    { id: `${OTHER}_2026-W50_1`, trackId: OTHER, weekId: "2026-W50", dayIndex: 1, status: "in-progress" },
  ];
  const tracks = [
    { id: TRACK, weeklyTarget: TARGET },
    { id: OTHER, weeklyTarget: 2 },
    { id: "empty-track", weeklyTarget: 1 },
  ];
  const index = applyCellsToDoneIndex({}, mixed);

  it("gives each track exactly computeStreak's result", () => {
    const streaks = computeStreaks(index, tracks, CURRENT);
    for (const t of tracks) {
      expect(streaks[t.id]).toBe(computeStreak(mixed.filter((c) => c.trackId === t.id), t.weeklyTarget, CURRENT));
    }
    expect(streaks).toEqual({ [TRACK]: 3, [OTHER]: 1, "empty-track": 0 });
  });

  it("only indexes done cells", () => {
    expect(Object.keys(index)).toHaveLength(mixed.filter((c) => c.status === "done").length);
    expect(index[`${OTHER}_2026-W50_1`]).toBeUndefined();
  });

  it("indexDoneCells builds the same index from the query's rows", () => {
    const rows = mixed.filter((c) => c.status === "done").map(({ id, trackId, weekId }) => ({ id, trackId, weekId }));
    expect(indexDoneCells(rows)).toEqual(index);
  });

  it("ignores done cells of tracks it isn't asked about (archived tracks)", () => {
    expect(computeStreaks(index, [{ id: OTHER, weeklyTarget: 2 }], CURRENT)).toEqual({ [OTHER]: 1 });
  });
});

describe("applyCellsToDoneIndex (local updates from the grid)", () => {
  const base = applyCellsToDoneIndex({}, history({ "2026-W51": 3, "2026-W52": 2 }));
  const streak = (index: ReturnType<typeof applyCellsToDoneIndex>) =>
    computeStreaks(index, [{ id: TRACK, weeklyTarget: TARGET }], CURRENT)[TRACK];

  it("a cell marked done is added: the current week reaches the target", () => {
    expect(streak(base)).toBe(1);
    const next = applyCellsToDoneIndex(base, [cell("2026-W52", 5, "done")]);
    expect(streak(next)).toBe(2);
    expect(base[`${TRACK}_2026-W52_5`]).toBeUndefined(); // base untouched
  });

  it("a done cell set back to in-progress or empty is removed", () => {
    expect(streak(applyCellsToDoneIndex(base, [cell("2026-W51", 0, "in-progress")]))).toBe(0);
    expect(streak(applyCellsToDoneIndex(base, [cell("2026-W51", 0, "empty")]))).toBe(0);
  });

  it("returns the same index when nothing changes (no re-render)", () => {
    expect(applyCellsToDoneIndex(base, [cell("2026-W51", 0, "done"), cell("2026-W40", 3, "empty")])).toBe(base);
    expect(applyCellsToDoneIndex(base, [])).toBe(base);
  });

  it("the last state of a cell wins when it comes more than once", () => {
    const next = applyCellsToDoneIndex(base, [cell("2026-W52", 5, "done"), cell("2026-W52", 5, "empty")]);
    expect(next[`${TRACK}_2026-W52_5`]).toBeUndefined();
  });
});
