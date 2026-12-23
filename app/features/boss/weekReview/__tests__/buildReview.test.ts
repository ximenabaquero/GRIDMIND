import { describe, expect, it } from "vitest";
import type { DoneDay } from "@/app/db/queries/weekReview";
import { getLocalWeekBounds } from "@/app/lib/bossResults";
import type { GymWeekSummary } from "@/app/lib/gymSummary";
import { offsetWeek } from "@/app/lib/types";
import { REVIEW_STREAK_WEEKS, buildWeekReviewPayload, reviewWindowStart, type ReviewSources } from "@/app/features/boss/weekReview/buildReview";
import { MAX_REVIEW_TRACKS, parseReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";

const WEEK = "2026-W51"; // Monday 14 December 2026
const BEFORE_WEEK = getLocalWeekBounds("2026-W40").startMs;

const track = (id: string, weeklyTarget: number, over: Partial<ReviewSources["tracks"][number]> = {}) => ({
  id,
  name: id.toUpperCase(),
  weeklyTarget,
  createdAt: BEFORE_WEEK,
  ...over,
});

const done = (trackId: string, weekId: string, ...dayIndexes: number[]): DoneDay[] =>
  dayIndexes.map((dayIndex) => ({ trackId, weekId, dayIndex }));

const gymWeek = (weekKey: string, over: Partial<GymWeekSummary> = {}): GymWeekSummary => ({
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
  ...over,
});

const sources = (over: Partial<ReviewSources> = {}): ReviewSources => ({
  result: { weekId: WEEK, pct: 75, doneCells: 6, totalTarget: 8, tier: "wounded" },
  previousPct: 100,
  bossName: "La Distracción",
  tracks: [track("guitar", 4), track("gym", 4)],
  doneDays: [],
  gymWeeks: null,
  ...over,
});

describe("reviewWindowStart", () => {
  it("reaches back the weeks a streak is counted over", () => {
    expect(reviewWindowStart(WEEK)).toBe(offsetWeek(WEEK, -(REVIEW_STREAK_WEEKS - 1)));
    expect(reviewWindowStart(WEEK)).toBe("2026-W40");
  });
});

describe("buildWeekReviewPayload", () => {
  it("carries the week's result, the week before and the boss", () => {
    const payload = buildWeekReviewPayload(sources());
    expect(payload).toMatchObject({ weekId: WEEK, pct: 75, tier: "wounded", previousPct: 100, boss: "La Distracción", gym: null });
  });

  it("marks the days each track was done that week, Monday first", () => {
    const payload = buildWeekReviewPayload(
      sources({ doneDays: [...done("guitar", WEEK, 0, 2, 3), ...done("gym", WEEK, 6), ...done("guitar", "2026-W50", 5)] })
    );
    expect(payload?.tracks[0]).toMatchObject({ name: "GUITAR", target: 4, days: [true, false, true, true, false, false, false] });
    expect(payload?.tracks[1].days).toEqual([false, false, false, false, false, false, true]);
  });

  it("counts a streak up to the reviewed week", () => {
    const doneDays = [
      ...done("guitar", WEEK, 0, 1, 2, 3),
      ...done("guitar", "2026-W50", 0, 1, 2, 3),
      ...done("guitar", "2026-W49", 0, 1, 2), // short of the target: the streak starts after it
      ...done("guitar", "2026-W48", 0, 1, 2, 3),
    ];
    expect(buildWeekReviewPayload(sources({ doneDays }))?.tracks[0].streak).toBe(2);
  });

  it("gives no streak to a track that missed its target that week", () => {
    const doneDays = [...done("guitar", WEEK, 0), ...done("guitar", "2026-W50", 0, 1, 2, 3)];
    expect(buildWeekReviewPayload(sources({ doneDays }))?.tracks[0].streak).toBe(0);
  });

  it("ignores done days after the reviewed week", () => {
    const doneDays = [...done("guitar", WEEK, 0, 1, 2, 3), ...done("guitar", "2026-W52", 0, 1, 2, 3)];
    expect(buildWeekReviewPayload(sources({ doneDays }))?.tracks[0].streak).toBe(1);
  });

  it("leaves out a track created after the week ended", () => {
    const later = getLocalWeekBounds("2026-W52").startMs + 1000;
    const payload = buildWeekReviewPayload(sources({ tracks: [track("guitar", 4), track("new", 3, { createdAt: later })] }));
    expect(payload?.tracks.map((t) => t.name)).toEqual(["GUITAR"]);
  });

  it("is null when no track took part in the week", () => {
    const later = getLocalWeekBounds("2026-W52").startMs + 1000;
    expect(buildWeekReviewPayload(sources({ tracks: [track("new", 3, { createdAt: later })] }))).toBeNull();
    expect(buildWeekReviewPayload(sources({ tracks: [] }))).toBeNull();
  });

  it("sends the first tracks only when there are too many", () => {
    const many = Array.from({ length: MAX_REVIEW_TRACKS + 3 }, (_, i) => track(`t${i}`, 2));
    expect(buildWeekReviewPayload(sources({ tracks: many }))?.tracks).toHaveLength(MAX_REVIEW_TRACKS);
  });

  it("keeps targets and percentages inside what the route accepts", () => {
    const payload = buildWeekReviewPayload(
      sources({ result: { weekId: WEEK, pct: 133.4, doneCells: 4, totalTarget: 3, tier: "victory" }, tracks: [track("odd", 9), track("zero", 0)] })
    );
    expect(payload?.pct).toBe(133);
    expect(payload?.tracks.map((t) => t.target)).toEqual([7, 1]);
  });

  it("never carries anything but names and numbers", () => {
    const payload = buildWeekReviewPayload(sources({ doneDays: done("guitar", WEEK, 0) }));
    expect(Object.keys(payload ?? {}).sort()).toEqual(["boss", "gym", "pct", "previousPct", "tier", "tracks", "weekId"]);
    expect(Object.keys(payload?.tracks[0] ?? {}).sort()).toEqual(["days", "name", "streak", "target"]);
  });

  it("is accepted by the route's own check", () => {
    const payload = buildWeekReviewPayload(
      sources({
        doneDays: done("guitar", WEEK, 0, 1),
        gymWeeks: [gymWeek("2026-12-14", { completedDates: ["2026-12-14"], volumeKg: 1234.56, streakWeeks: 2 })],
      })
    );
    expect(parseReviewPayload(JSON.parse(JSON.stringify(payload))).ok).toBe(true);
  });
});

describe("the gym in the report", () => {
  it("is left out when the gym is not connected", () => {
    expect(buildWeekReviewPayload(sources({ gymWeeks: null }))?.gym).toBeNull();
  });

  it("is left out when the gym tracker had written nothing by then", () => {
    expect(buildWeekReviewPayload(sources({ gymWeeks: [] }))?.gym).toBeNull();
    expect(buildWeekReviewPayload(sources({ gymWeeks: [gymWeek("2026-12-21")] }))?.gym).toBeNull();
  });

  it("gives that week's numbers and last week's volume", () => {
    const gymWeeks = [
      gymWeek("2026-12-07", { completedDates: ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"], volumeKg: 15200, streakWeeks: 3 }),
      gymWeek("2026-12-14", {
        completedDates: ["2026-12-14", "2026-12-16", "2026-12-17"],
        volumeKg: 12450,
        streakWeeks: 3,
        records: [
          { name: "Press banca", weightKg: 60, previousKg: 57.5 },
          { name: "Remo", weightKg: 40, previousKg: null },
        ],
      }),
    ];
    expect(buildWeekReviewPayload(sources({ gymWeeks }))?.gym).toEqual({
      goalDays: 4,
      completedDays: 3,
      streakWeeks: 3,
      volumeKg: 12450,
      previousVolumeKg: 15200,
      records: 2,
    });
  });

  it("counts a week without a row as zero days, with the latest goal known", () => {
    const gymWeeks = [gymWeek("2026-11-30", { goalDays: 3, completedDates: ["2026-11-30"], volumeKg: 800, streakWeeks: 1 })];
    expect(buildWeekReviewPayload(sources({ gymWeeks }))?.gym).toEqual({
      goalDays: 3,
      completedDays: 0,
      streakWeeks: 0,
      volumeKg: 0,
      previousVolumeKg: null,
      records: 0,
    });
  });

  it("does not look at rows after the reviewed week", () => {
    const gymWeeks = [gymWeek("2026-12-14", { goalDays: 2 }), gymWeek("2026-12-21", { goalDays: 6, volumeKg: 9999 })];
    expect(buildWeekReviewPayload(sources({ gymWeeks }))?.gym).toMatchObject({ goalDays: 2, volumeKg: 0 });
  });
});
