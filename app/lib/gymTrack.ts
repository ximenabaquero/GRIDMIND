import type { Track, TrackConfig } from "./types";
import { getDayIndexUTC, getWeekIdUTC } from "./types";
import type { GymWeekSummary } from "./gymSummary";
import { getTodayLocal } from "./today";

// The track of the gym: a workout completed in the gym tracker marks its day as done.
// Here is which track that is and which days were trained; app/features/gym/gymSync.ts stores
// them. No network in here.

/** "Gym", "Gimnasio", "Gym 💪", "Ir al gimnasio": the name says it is the gym's track. */
function isGymName(name: string): boolean {
  return /(^|[^\p{L}])(gym|gimnasio)($|[^\p{L}])/iu.test(name);
}

type LinkableTrack = Pick<Track, "id" | "name" | "config" | "archivedAt">;

/** The tracks a workout marks. The ones the user chose (TrackConfig.followsGym) or, if
 *  none was, the one called like the gym: only if there is a single one, because between
 *  two of them only the user knows which it is. */
export function gymTracksOf<T extends LinkableTrack>(tracks: readonly T[]): T[] {
  const active = tracks.filter((track) => !track.archivedAt);
  const chosen = active.filter((track) => track.config.followsGym === true);
  if (chosen.length > 0) return chosen;
  const named = active.filter((track) => track.config.followsGym === undefined && isGymName(track.name));
  return named.length === 1 ? named : [];
}

/** A config with the user's choice, or without one (undefined: the name decides). */
export function withGymLink(config: TrackConfig, followsGym: boolean | undefined): TrackConfig {
  const next: TrackConfig = { ...config };
  if (followsGym === undefined) delete next.followsGym;
  else next.followsGym = followsGym;
  return next;
}

/** A day with a completed workout. */
export interface TrainedDay {
  dateKey: string; // "YYYY-MM-DD"
  weekId: string;
  dayIndex: number; // 0 = Monday … 6 = Sunday
  /** When it was completed (ms), if the gym tracker says so. It only does for the last
   *  workout of each week. */
  completedAt: number | null;
}

/** The days of `weekIds` with a completed workout, in order. A day that was only started
 *  isn't one, nor is a day after `todayKey` (a phone with the wrong date). */
export function trainedDays(
  weeks: readonly GymWeekSummary[],
  weekIds: Iterable<string>,
  todayKey: string
): TrainedDay[] {
  const wanted = new Set(weekIds);
  const days = new Map<string, TrainedDay>();
  for (const { completedDates, lastCompletedAt } of weeks) {
    const last = lastCompletedAt ? new Date(lastCompletedAt) : null;
    for (const dateKey of completedDates) {
      const [year, month, day] = dateKey.split("-").map(Number);
      const weekId = getWeekIdUTC(year, month - 1, day);
      if (dateKey > todayKey || !wanted.has(weekId)) continue;
      const completedAt = last && getTodayLocal(last).dateKey === dateKey ? last.getTime() : null;
      days.set(dateKey, { dateKey, weekId, dayIndex: getDayIndexUTC(year, month - 1, day), completedAt });
    }
  }
  return [...days.values()].sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
}
