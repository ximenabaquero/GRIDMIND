import { isWeekBefore } from "./types";
import { getTodayLocal } from "./today";

/** localStorage key prefix of the weekly boss results: `boss_result_<weekId>`. */
export const BOSS_RESULT_PREFIX = "boss_result_";

/** Only a week that has already ended can have a boss result. An entry for the
 *  current (or a future) week is a stale mid-week result written by the old
 *  week-navigation bug (B4). Settling ended weeks properly, and persisting the
 *  results in Supabase, is Phase 1. */
export function isSettledBossWeek(
  weekId: string,
  todayWeekId: string = getTodayLocal().weekId
): boolean {
  return isWeekBefore(weekId, todayWeekId);
}

/** Removes every stored boss result of a week that hasn't ended yet, so an old
 *  mid-week defeat can't show up as that week's result once it ends. A no-op
 *  when localStorage is unavailable (SSR, private mode, blocked storage). */
export function clearStaleBossResults(todayWeekId: string = getTodayLocal().weekId): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(BOSS_RESULT_PREFIX)) continue;
      const weekId = key.slice(BOSS_RESULT_PREFIX.length);
      if (!isSettledBossWeek(weekId, todayWeekId)) localStorage.removeItem(key);
    }
  } catch {
    // localStorage unavailable: nothing to clean
  }
}
