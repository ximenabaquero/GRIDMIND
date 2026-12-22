import { describe, expect, it, vi } from "vitest";
import { computeWeekStats } from "@/app/features/dashboard/Dashboard";
import type { Cell, CellStatus, Track } from "@/app/lib/types";

// Dashboard reaches the queries through the stores, and the real client is created at
// import time from NEXT_PUBLIC_* env vars.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const WEEK = "2026-W51";
const SATURDAY = { weekId: WEEK, dayIndex: 5 };

const track = (id: string, weeklyTarget: number, kind: "task-based" | "session-based" = "task-based"): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "🎯",
  weeklyTarget,
  createdAt: 0,
  order: 0,
  config: { kind, reflectionLevel: "none", reflectionFields: {} },
});

const cell = (trackId: string, dayIndex: number, status: CellStatus = "done", weekId = WEEK): Cell => ({
  id: `${trackId}_${weekId}_${dayIndex}`,
  trackId,
  weekId,
  dayIndex,
  status,
});

const days = (trackId: string, count: number) => Array.from({ length: count }, (_, i) => cell(trackId, i));

describe("computeWeekStats", () => {
  it("doesn't go over 100 % when a track with done cells is archived", () => {
    const gym = track("gym", 5);
    // "piano" was archived this week: it is no longer in the active tracks, its cells are.
    const cells = [...days("gym", 5), ...days("piano", 4)];

    expect(computeWeekStats(cells, [gym], WEEK, SATURDAY)).toMatchObject({
      pct: 100,
      doneCells: 5,
      totalTarget: 5,
    });
  });

  it("archiving a track leaves the percentage of the ones that stay", () => {
    const gym = track("gym", 4);
    const piano = track("piano", 4);
    const cells = [...days("gym", 1), ...days("piano", 4)];

    expect(computeWeekStats(cells, [gym, piano], WEEK, SATURDAY)).toMatchObject({ pct: 63, doneCells: 5, totalTarget: 8 });
    expect(computeWeekStats(cells, [gym], WEEK, SATURDAY)).toMatchObject({ pct: 25, doneCells: 1, totalTarget: 4 });
  });

  it("shows 0 % without active tracks, even if archived ones have done cells", () => {
    expect(computeWeekStats(days("piano", 4), [], WEEK, SATURDAY)).toMatchObject({ pct: 0, doneCells: 0, totalTarget: 0 });
  });

  it("only counts done cells of the displayed week", () => {
    const cells = [
      cell("gym", 0),
      cell("gym", 1, "in-progress"),
      cell("gym", 2, "ghost"),
      cell("gym", 3, "done", "2026-W50"),
    ];
    expect(computeWeekStats(cells, [track("gym", 4)], WEEK, SATURDAY)).toMatchObject({ pct: 25, doneCells: 1 });
  });

  it("adds up the minutes of the active session tracks", () => {
    const cells = [
      { ...cell("guitar", 0), session: { duration: 1800, startedAt: 0 } },
      { ...cell("piano", 0), session: { duration: 600, startedAt: 0 } },
    ];
    expect(computeWeekStats(cells, [track("guitar", 5, "session-based")], WEEK, SATURDAY).practiceMinutes).toBe(30);
  });

  it("counts what is left today only in the current week", () => {
    const tracks = [track("gym", 5), track("read", 1), track("uni", 5)];
    // gym: done today. read: weekly target met. uni: still pending.
    const cells = [cell("gym", 5), cell("read", 0), cell("uni", 0)];

    expect(computeWeekStats(cells, tracks, WEEK, SATURDAY)).toMatchObject({ remaining: 1, weekState: "current" });
    expect(computeWeekStats(cells, tracks, WEEK, { weekId: "2026-W52", dayIndex: 5 })).toMatchObject({
      remaining: 0,
      weekState: "past",
    });
    expect(computeWeekStats(cells, tracks, WEEK, { weekId: "2026-W50", dayIndex: 5 })).toMatchObject({
      remaining: 0,
      weekState: "future",
    });
  });
});
