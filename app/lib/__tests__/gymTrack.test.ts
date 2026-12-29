import { describe, expect, it } from "vitest";
import type { GymWeekSummary } from "@/app/lib/gymSummary";
import { gymTracksOf, trainedDays, withGymLink } from "@/app/lib/gymTrack";
import type { Track, TrackConfig } from "@/app/lib/types";

const CONFIG: TrackConfig = { kind: "task-based", reflectionLevel: "none", reflectionFields: {} };
const track = (name: string, followsGym?: boolean, archivedAt?: number): Track => ({
  id: name,
  name,
  color: "#10B981",
  icon: "💪",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  archivedAt,
  config: withGymLink(CONFIG, followsGym),
});
const names = (tracks: Track[]) => gymTracksOf(tracks).map((t) => t.name);

const week = (over: Partial<GymWeekSummary>): GymWeekSummary => ({
  weekKey: "2026-12-21",
  goalDays: 4,
  completedDates: [],
  startedDates: [],
  volumeKg: 0,
  volumeEstimated: false,
  streakWeeks: 0,
  records: [],
  lastCompletedAt: null,
  updatedAt: null,
  ...over,
});

describe("gymTracksOf", () => {
  it.each(["Gym", "gym", "Gimnasio", "GIMNASIO", "Gym 💪", "Ir al gimnasio", "Rutina/gym"])("%s is the gym's track", (name) => {
    expect(names([track("Guitarra"), track(name)])).toEqual([name]);
  });

  it.each(["Gimnasia", "Gymkana", "Guitarra", "Pilates", ""])("«%s» isn't", (name) => {
    expect(names([track(name)])).toEqual([]);
  });

  it("two with that name: neither, only the user knows which one it is", () => {
    expect(names([track("Gym"), track("Gym pierna")])).toEqual([]);
  });

  it("what the user chose wins over the name", () => {
    expect(names([track("Gym"), track("Fuerza", true)])).toEqual(["Fuerza"]);
    expect(names([track("Gym", false)])).toEqual([]);
    expect(names([track("Gym", false), track("Gimnasio")])).toEqual(["Gimnasio"]);
    expect(names([track("Fuerza", true), track("Cardio", true)])).toEqual(["Fuerza", "Cardio"]);
  });

  it("an archived track doesn't count, chosen or not", () => {
    expect(names([track("Fuerza", true, 1), track("Gym")])).toEqual(["Gym"]);
    expect(names([track("Gym", undefined, 1)])).toEqual([]);
  });
});

describe("withGymLink", () => {
  it("keeps the rest of the config, and leaves no key without a choice", () => {
    const image = { ...CONFIG, image: "data:image/png;base64,AA==" };
    expect(withGymLink(image, true)).toEqual({ ...image, followsGym: true });
    expect("followsGym" in withGymLink({ ...image, followsGym: true }, undefined)).toBe(false);
  });
});

describe("trainedDays", () => {
  const keys = (weeks: GymWeekSummary[], weekIds: string[], today = "2026-12-25") =>
    trainedDays(weeks, weekIds, today).map((d) => `${d.weekId}_${d.dayIndex}`);

  it("gives the completed days of the weeks asked for, not the started ones", () => {
    const weeks = [
      week({ weekKey: "2026-12-14", completedDates: ["2026-12-20"] }),
      week({ completedDates: ["2026-12-21", "2026-12-23"], startedDates: ["2026-12-24"] }),
    ];
    expect(keys(weeks, ["2026-W52"])).toEqual(["2026-W52_0", "2026-W52_2"]);
    expect(keys(weeks, ["2026-W51"])).toEqual(["2026-W51_6"]);
    expect(keys(weeks, [])).toEqual([]);
  });

  it("leaves out a day that hasn't come", () => {
    expect(keys([week({ completedDates: ["2026-12-25", "2026-12-26"] })], ["2026-W52"])).toEqual(["2026-W52_4"]);
  });

  it("follows the ISO week across New Year", () => {
    const weeks = [week({ weekKey: "2026-12-28", completedDates: ["2026-12-31", "2027-01-01"] })];
    expect(keys(weeks, ["2026-W53"], "2027-01-03")).toEqual(["2026-W53_3", "2026-W53_4"]);
  });

  it("only the last workout has its time, on its local day", () => {
    // 21:30 in Bogotá: already the 24th in UTC.
    const weeks = [week({ completedDates: ["2026-12-21", "2026-12-23"], lastCompletedAt: "2026-12-24T02:30:00Z" })];
    expect(trainedDays(weeks, ["2026-W52"], "2026-12-25").map((d) => d.completedAt)).toEqual([
      null,
      Date.parse("2026-12-24T02:30:00Z"),
    ]);
  });
});
