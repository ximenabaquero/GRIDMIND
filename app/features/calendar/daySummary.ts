import type { Track } from "@/app/lib/types";
import type { DayStatus, DayTask } from "./useCalendarCells";
import { formatDayAndMonth } from "./dateLabels";

export interface TrackDot {
  track: Track;
  done: boolean;
}

/** One dot per track with something on a day (tasks, or already done), in the
 *  tracks' order, so a track keeps its place from one day to the next. */
export function getTrackDots(tasks: DayTask[], doneStatuses: DayStatus[]): TrackDot[] {
  const dots = new Map<string, TrackDot>();
  for (const { track } of tasks) dots.set(track.id, { track, done: false });
  for (const { track } of doneStatuses) dots.set(track.id, { track, done: true });
  return [...dots.values()].sort((a, b) => a.track.order - b.track.order);
}

/** Accessible name of a day of the month: "sábado 19 de diciembre, 3 tracks, 1 hecho".
 *  Without dots it's only the date: the month may still be loading, so it
 *  doesn't claim the day is empty. */
export function daySummaryLabel(dateKey: string, dots: TrackDot[]): string {
  const date = formatDayAndMonth(dateKey);
  if (dots.length === 0) return date;
  const done = dots.filter((d) => d.done).length;
  return `${date}, ${dots.length} ${dots.length === 1 ? "track" : "tracks"}, ${done} ${done === 1 ? "hecho" : "hechos"}`;
}
