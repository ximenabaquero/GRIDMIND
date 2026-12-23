import type { DoneDay } from "@/app/db/queries/weekReview";
import { isTrackInBossWeek } from "@/app/lib/bossResults";
import { gymWeekKey, shiftDateKey, type GymWeekSummary } from "@/app/lib/gymSummary";
import { computeStreakFromCounts, type DoneCountsByWeek } from "@/app/lib/streaks";
import { offsetWeek, type BossResultData, type Track } from "@/app/lib/types";
import { MAX_REVIEW_TRACKS, type ReviewGym, type ReviewTrack, type WeekReviewPayload } from "./reviewPayload";

// Turns what the app already knows about a finished week into the request of the boss's
// report. Only names of tracks and numbers come out of here (see reviewPayload).

/** Weeks of done days the report reads, the reviewed one included: a streak in it is
 *  counted up to this many weeks. */
export const REVIEW_STREAK_WEEKS = 12;

/** The first week whose done days the report of `weekId` needs. */
export function reviewWindowStart(weekId: string): string {
  return offsetWeek(weekId, -(REVIEW_STREAK_WEEKS - 1));
}

export interface ReviewSources {
  /** The settled week. */
  result: BossResultData;
  /** The result of the week before, if it was settled. */
  previousPct: number | null;
  bossName: string;
  /** The user's tracks as the app holds them (the active ones), in their order. */
  tracks: readonly Pick<Track, "id" | "name" | "weeklyTarget" | "createdAt" | "archivedAt">[];
  /** Their done days from reviewWindowStart(weekId) to the reviewed week. */
  doneDays: readonly DoneDay[];
  /** The gym tracker's rows that were read; null when the gym is not connected. */
  gymWeeks: readonly GymWeekSummary[] | null;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

function reviewTrack(track: ReviewSources["tracks"][number], weekId: string, doneDays: readonly DoneDay[]): ReviewTrack {
  const days = Array.from({ length: 7 }, () => false);
  const counts: DoneCountsByWeek = {};
  for (const day of doneDays) {
    if (day.trackId !== track.id || day.weekId > weekId) continue;
    counts[day.weekId] = (counts[day.weekId] ?? 0) + 1;
    if (day.weekId === weekId && day.dayIndex >= 0 && day.dayIndex <= 6) days[day.dayIndex] = true;
  }
  const target = clamp(track.weeklyTarget, 1, 7);
  // Seen from the week after, every week up to the reviewed one is a finished week.
  const streak = computeStreakFromCounts(counts, target, offsetWeek(weekId, 1));
  return { name: track.name, target, days, streak: Math.min(streak, REVIEW_STREAK_WEEKS) };
}

/** The gym in the reviewed week. A week without a row is a week with zero days, as long
 *  as the gym tracker had written something by then; before that there is no gym to
 *  talk about. */
function reviewGym(weekId: string, gymWeeks: readonly GymWeekSummary[] | null): ReviewGym | null {
  if (!gymWeeks) return null;
  const weekKey = gymWeekKey(weekId);
  const upTo = gymWeeks.filter((w) => w.weekKey <= weekKey).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
  if (upTo.length === 0) return null;
  const week = upTo.find((w) => w.weekKey === weekKey);
  const previous = upTo.find((w) => w.weekKey === shiftDateKey(weekKey, -7));
  return {
    goalDays: clamp((week ?? upTo[0]).goalDays, 1, 7),
    completedDays: clamp(week?.completedDates.length ?? 0, 0, 7),
    streakWeeks: clamp(week?.streakWeeks ?? 0, 0, 9999),
    volumeKg: Math.max(0, week?.volumeKg ?? 0),
    previousVolumeKg: previous ? Math.max(0, previous.volumeKg) : null,
    records: clamp(week?.records.length ?? 0, 0, 99),
  };
}

/** The request for the report of a settled week. Null when none of the tracks took part
 *  in that week: there is nothing to report on. Only the first MAX_REVIEW_TRACKS tracks
 *  are sent. */
export function buildWeekReviewPayload(sources: ReviewSources): WeekReviewPayload | null {
  const { result, tracks, doneDays } = sources;
  const { weekId } = result;
  const inWeek = tracks.filter((track) => isTrackInBossWeek(track, weekId)).slice(0, MAX_REVIEW_TRACKS);
  if (inWeek.length === 0) return null;
  return {
    weekId,
    pct: clamp(result.pct, 0, 999),
    tier: result.tier,
    previousPct: sources.previousPct === null ? null : clamp(sources.previousPct, 0, 999),
    boss: sources.bossName,
    tracks: inWeek.map((track) => reviewTrack(track, weekId, doneDays)),
    gym: reviewGym(weekId, sources.gymWeeks),
  };
}
