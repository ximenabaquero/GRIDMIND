import type { TrackLoadStatus } from "@/app/store/trackStore";

/** The last load of a month that finished, well or badly. */
export interface SettledLoad {
  monthKey: string;
  /** Which attempt it was: a retry asks for the same month again. */
  attempt: number;
  failed: boolean;
}

export interface MonthStatus {
  loading: boolean;
  /** The month in view failed to load. Stays true while a retry is in flight. */
  failed: boolean;
  /** The month's cells are known. Until then its days look empty because they are
   *  unknown, not because they are: don't open them. DayModal changes the day it is
   *  shown, so a task added to a day that only looks empty would replace the stored ones. */
  ready: boolean;
}

/** What the calendar knows about the month in view. The month is only requested once
 *  there are tracks, so without them it depends on how their own load went. */
export function getMonthStatus(
  view: { monthKey: string; attempt: number },
  settled: SettledLoad | null,
  tracks: { hasTracks: boolean; status: TrackLoadStatus }
): MonthStatus {
  if (!tracks.hasTracks) {
    return {
      loading: tracks.status === "idle" || tracks.status === "loading",
      failed: false, // the Dashboard already shows that the tracks failed, with its own retry
      ready: tracks.status === "ready",
    };
  }
  const ofThisMonth = settled !== null && settled.monthKey === view.monthKey ? settled : null;
  const loading = ofThisMonth === null || ofThisMonth.attempt !== view.attempt;
  const failed = ofThisMonth !== null && ofThisMonth.failed;
  return { loading, failed, ready: !loading && !failed };
}
