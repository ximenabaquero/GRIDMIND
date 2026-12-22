import { describe, expect, it } from "vitest";
import type { Cell, CellStatus, Track } from "@/app/lib/types";
import type { DayStatus, DayTask } from "../useCalendarCells";
import { daySummaryLabel, getTrackDots } from "../daySummary";

const track = (id: string, order: number): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "🎯",
  weeklyTarget: 5,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  createdAt: 0,
  order,
});
const guitar = track("guitar", 0);
const gym = track("gym", 1);
const uni = track("uni", 2);

const task = (t: Track, status: CellStatus, done = false): DayTask => {
  const cell: Cell = { id: `${t.id}_2026-W51_5`, trackId: t.id, weekId: "2026-W51", dayIndex: 5, status };
  return { track: t, cell, task: { id: `${t.id}-${Math.random()}`, text: "x", done } };
};
const done = (t: Track): DayStatus => ({ track: t, status: "done" });

describe("getTrackDots", () => {
  it("gives one dot per track, however many tasks it has", () => {
    expect(getTrackDots([task(gym, "in-progress", true), task(gym, "in-progress")], [])).toEqual([
      { track: gym, done: false },
    ]);
  });

  it("marks a track done by its cell's status, with or without tasks", () => {
    expect(getTrackDots([task(gym, "done", true)], [done(gym), done(guitar)])).toEqual([
      { track: guitar, done: true },
      { track: gym, done: true },
    ]);
  });

  it("keeps the tracks' order", () => {
    const dots = getTrackDots([task(uni, "empty"), task(guitar, "empty")], [done(gym)]);
    expect(dots.map((d) => d.track.id)).toEqual(["guitar", "gym", "uni"]);
  });
});

describe("daySummaryLabel", () => {
  it("counts tracks and done ones, with the right plurals", () => {
    const dots = getTrackDots([task(uni, "empty"), task(guitar, "empty")], [done(gym)]);
    expect(daySummaryLabel("2026-12-19", dots)).toBe("sábado 19 de diciembre, 3 tracks, 1 hecho");
    expect(daySummaryLabel("2026-12-19", getTrackDots([], [done(gym), done(uni)]))).toBe(
      "sábado 19 de diciembre, 2 tracks, 2 hechos"
    );
    expect(daySummaryLabel("2026-12-19", getTrackDots([task(uni, "empty")], []))).toBe(
      "sábado 19 de diciembre, 1 track, 0 hechos"
    );
  });

  it("is only the date when nothing is known of the day", () => {
    expect(daySummaryLabel("2026-12-20", [])).toBe("domingo 20 de diciembre");
  });
});
