import { describe, expect, it } from "vitest";
import { computeStreak } from "@/app/lib/streaks";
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
