import { describe, expect, it } from "vitest";
import {
  buildGymOverview,
  gymDayIndex,
  gymWeekKey,
  parseGymWeekSummary,
  shiftDateKey,
  type GymWeekSummary,
} from "@/app/lib/gymSummary";

// 2026-W51 = Mon 14 … Sun 20 Dec 2026. Its week_key is "2026-12-14".
const THIS_WEEK = "2026-12-14";
const LAST_WEEK = "2026-12-07";

function week(weekKey: string, extra: Partial<GymWeekSummary> = {}): GymWeekSummary {
  return {
    weekKey,
    goalDays: 4,
    completedDates: [],
    startedDates: [],
    volumeKg: 0,
    volumeEstimated: false,
    streakWeeks: 0,
    records: [],
    lastCompletedAt: null,
    updatedAt: null,
    ...extra,
  };
}

/** A row as the API returns it. */
function row(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    week_key: THIS_WEEK,
    goal_days: 4,
    completed_dates: ["2026-12-14", "2026-12-16"],
    started_dates: ["2026-12-17"],
    volume_kg: 12450.5,
    volume_estimated: true,
    streak_weeks: 3,
    records: [{ name: "Sentadilla", weightKg: 62.5, previousKg: 60 }],
    last_completed_at: "2026-12-16T23:10:00+00:00",
    updated_at: "2026-12-17T12:00:00+00:00",
    ...extra,
  };
}

describe("gymWeekKey", () => {
  it("is the Monday of the ISO week", () => {
    expect(gymWeekKey("2026-W51")).toBe("2026-12-14");
  });

  it("follows weeks across New Year", () => {
    expect(gymWeekKey("2026-W53")).toBe("2026-12-28"); // Mon 28 Dec 2026 … Sun 3 Jan 2027
    expect(gymWeekKey("2027-W01")).toBe("2027-01-04");
    expect(gymWeekKey("2026-W01")).toBe("2025-12-29"); // W01 of 2026 starts in 2025
  });
});

describe("shiftDateKey", () => {
  it("moves by whole days, across months and years", () => {
    expect(shiftDateKey("2026-12-14", -7)).toBe("2026-12-07");
    expect(shiftDateKey("2026-12-28", 7)).toBe("2027-01-04");
    expect(shiftDateKey("2028-03-01", -1)).toBe("2028-02-29");
  });
});

describe("gymDayIndex", () => {
  it("places a day inside its week, Monday first", () => {
    expect(gymDayIndex("2026-12-14", THIS_WEEK)).toBe(0);
    expect(gymDayIndex("2026-12-19", THIS_WEEK)).toBe(5);
    expect(gymDayIndex("2026-12-20", THIS_WEEK)).toBe(6);
  });

  it("answers -1 for a day of another week", () => {
    expect(gymDayIndex("2026-12-13", THIS_WEEK)).toBe(-1);
    expect(gymDayIndex("2026-12-21", THIS_WEEK)).toBe(-1);
  });
});

describe("parseGymWeekSummary", () => {
  it("reads a full row", () => {
    expect(parseGymWeekSummary(row())).toEqual({
      weekKey: THIS_WEEK,
      goalDays: 4,
      completedDates: ["2026-12-14", "2026-12-16"],
      startedDates: ["2026-12-17"],
      volumeKg: 12450.5,
      volumeEstimated: true,
      streakWeeks: 3,
      records: [{ name: "Sentadilla", weightKg: 62.5, previousKg: 60 }],
      lastCompletedAt: "2026-12-16T23:10:00+00:00",
      updatedAt: "2026-12-17T12:00:00+00:00",
    });
  });

  it("accepts numbers sent as text", () => {
    const parsed = parseGymWeekSummary(row({ volume_kg: "980.0", goal_days: "3", streak_weeks: "2" }));
    expect(parsed).toMatchObject({ volumeKg: 980, goalDays: 3, streakWeeks: 2 });
  });

  it("rejects a row without a valid week or goal", () => {
    expect(parseGymWeekSummary(row({ week_key: "2026-W51" }))).toBeNull();
    expect(parseGymWeekSummary(row({ week_key: null }))).toBeNull();
    expect(parseGymWeekSummary(row({ goal_days: null }))).toBeNull();
    expect(parseGymWeekSummary(row({ goal_days: 0 }))).toBeNull();
  });

  it("treats anything else it cannot read as nothing that week", () => {
    const parsed = parseGymWeekSummary(
      row({
        completed_dates: null,
        started_dates: "2026-12-17",
        volume_kg: null,
        volume_estimated: null,
        streak_weeks: -2,
        records: { name: "Sentadilla" },
        last_completed_at: "ayer",
        updated_at: null,
      })
    );
    expect(parsed).toEqual(week(THIS_WEEK));
  });

  it("sorts the days, drops repeats and bad dates, and never lists a day twice", () => {
    const parsed = parseGymWeekSummary(
      row({
        completed_dates: ["2026-12-16", "2026-12-14", "2026-12-16", "16/12/2026", 20261216],
        started_dates: ["2026-12-17", "2026-12-14"],
      })
    );
    expect(parsed?.completedDates).toEqual(["2026-12-14", "2026-12-16"]);
    expect(parsed?.startedDates).toEqual(["2026-12-17"]); // the 14th was completed
  });

  it("keeps only the records it can show", () => {
    const parsed = parseGymWeekSummary(
      row({
        records: [
          { name: "Sentadilla", weightKg: 62.5, previousKg: 60 },
          { name: "  Press banca ", weightKg: "40", previousKg: null },
          { name: "", weightKg: 30, previousKg: 25 },
          { name: "Remo", weightKg: 0, previousKg: null },
          { name: "Curl" },
          "Peso muerto",
          null,
        ],
      })
    );
    expect(parsed?.records).toEqual([
      { name: "Sentadilla", weightKg: 62.5, previousKg: 60 },
      { name: "Press banca", weightKg: 40, previousKg: null },
    ]);
  });

  it("caps the goal at seven days", () => {
    expect(parseGymWeekSummary(row({ goal_days: 9 }))?.goalDays).toBe(7);
  });
});

describe("buildGymOverview", () => {
  it("answers null when nothing has arrived", () => {
    expect(buildGymOverview([], THIS_WEEK)).toBeNull();
  });

  it("ignores rows dated after this week", () => {
    expect(buildGymOverview([week("2026-12-21", { streakWeeks: 9 })], THIS_WEEK)).toBeNull();
  });

  it("shows this week's row", () => {
    const overview = buildGymOverview(
      [
        week(LAST_WEEK, { completedDates: ["2026-12-08", "2026-12-10"], volumeKg: 9000, updatedAt: "2026-12-10T20:00:00Z" }),
        week(THIS_WEEK, {
          goalDays: 3,
          completedDates: ["2026-12-14", "2026-12-16"],
          startedDates: ["2026-12-18"],
          volumeKg: 12000,
          volumeEstimated: true,
          streakWeeks: 5,
          records: [{ name: "Sentadilla", weightKg: 62.5, previousKg: 60 }],
          updatedAt: "2026-12-18T15:00:00Z",
        }),
      ],
      THIS_WEEK
    );
    expect(overview).toEqual({
      weekKey: THIS_WEEK,
      goalDays: 3,
      completedDates: ["2026-12-14", "2026-12-16"],
      startedDates: ["2026-12-18"],
      goalMet: false,
      streakWeeks: 5,
      volumeKg: 12000,
      volumeEstimated: true,
      previousVolumeKg: 9000,
      records: [{ name: "Sentadilla", weightKg: 62.5, previousKg: 60 }],
      lastWorkoutDate: "2026-12-16",
      updatedAt: "2026-12-18T15:00:00Z",
    });
  });

  it("does not care about the order of the rows", () => {
    const rows = [
      week("2026-11-30", { completedDates: ["2026-12-01"] }),
      week(THIS_WEEK, { completedDates: ["2026-12-15"], streakWeeks: 2 }),
      week(LAST_WEEK, { volumeKg: 500 }),
    ];
    const a = buildGymOverview(rows, THIS_WEEK);
    const b = buildGymOverview([...rows].reverse(), THIS_WEEK);
    expect(a).toEqual(b);
    expect(a?.previousVolumeKg).toBe(500);
  });

  it("marks the goal as met once the completed days reach it", () => {
    const three = ["2026-12-14", "2026-12-15", "2026-12-16"];
    expect(buildGymOverview([week(THIS_WEEK, { goalDays: 3, completedDates: three })], THIS_WEEK)?.goalMet).toBe(true);
    expect(buildGymOverview([week(THIS_WEEK, { goalDays: 4, completedDates: three })], THIS_WEEK)?.goalMet).toBe(false);
  });

  describe("streak as of today", () => {
    it("is this week's row when there is one, even with the week half done", () => {
      const rows = [week(LAST_WEEK, { streakWeeks: 4 }), week(THIS_WEEK, { streakWeeks: 4, completedDates: ["2026-12-14"] })];
      expect(buildGymOverview(rows, THIS_WEEK)?.streakWeeks).toBe(4);
    });

    it("without a row this week, is last week's if last week met its goal", () => {
      const done = ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"];
      const rows = [week(LAST_WEEK, { goalDays: 4, completedDates: done, streakWeeks: 6 })];
      expect(buildGymOverview(rows, THIS_WEEK)?.streakWeeks).toBe(6);
    });

    it("without a row this week, is 0 if last week fell short (its row still carries the old streak)", () => {
      const rows = [week(LAST_WEEK, { goalDays: 4, completedDates: ["2026-12-08"], streakWeeks: 6 })];
      expect(buildGymOverview(rows, THIS_WEEK)?.streakWeeks).toBe(0);
    });

    it("is 0 when the latest row is older than last week", () => {
      const done = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"];
      const rows = [week("2026-11-30", { goalDays: 4, completedDates: done, streakWeeks: 6 })];
      expect(buildGymOverview(rows, THIS_WEEK)?.streakWeeks).toBe(0);
    });
  });

  describe("a week with no row yet", () => {
    const rows = [
      week("2026-11-30", { goalDays: 3, completedDates: ["2026-12-01", "2026-12-03"], volumeKg: 700 }),
      week(LAST_WEEK, { goalDays: 5, completedDates: [], volumeKg: 0, updatedAt: "2026-12-07T08:00:00Z" }),
    ];
    const overview = buildGymOverview(rows, THIS_WEEK);

    it("counts zero days and keeps the latest known goal", () => {
      expect(overview).toMatchObject({ goalDays: 5, completedDates: [], startedDates: [], goalMet: false, volumeKg: 0, records: [] });
    });

    it("still compares with last week and says how fresh the data is", () => {
      expect(overview).toMatchObject({ previousVolumeKg: 0, updatedAt: "2026-12-07T08:00:00Z" });
    });

    it("finds the last workout in an earlier week", () => {
      expect(overview?.lastWorkoutDate).toBe("2026-12-03");
    });
  });

  it("has no previous volume when last week has no row", () => {
    const rows = [week("2026-11-30", { volumeKg: 700 }), week(THIS_WEEK, { volumeKg: 900 })];
    expect(buildGymOverview(rows, THIS_WEEK)?.previousVolumeKg).toBeNull();
  });

  it("reads the last workout from the days, since the time can be missing", () => {
    const rows = [week(THIS_WEEK, { completedDates: ["2026-12-14", "2026-12-17"], lastCompletedAt: null })];
    expect(buildGymOverview(rows, THIS_WEEK)?.lastWorkoutDate).toBe("2026-12-17");
  });

  it("has no last workout when no week read has a completed day", () => {
    const rows = [week(LAST_WEEK), week(THIS_WEEK, { startedDates: ["2026-12-15"] })];
    expect(buildGymOverview(rows, THIS_WEEK)?.lastWorkoutDate).toBeNull();
  });

  it("takes the freshest write among the weeks, whatever its week", () => {
    const rows = [
      week(LAST_WEEK, { updatedAt: "2026-12-19T10:00:00Z" }), // a past week fixed later
      week(THIS_WEEK, { updatedAt: "2026-12-18T15:00:00Z" }),
    ];
    expect(buildGymOverview(rows, THIS_WEEK)?.updatedAt).toBe("2026-12-19T10:00:00Z");
  });
});
