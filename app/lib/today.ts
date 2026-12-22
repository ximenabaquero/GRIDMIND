import { getWeekIdUTC, isWeekBefore } from "./types";

export interface TodayLocal {
  year: number;
  month0: number;   // 0-indexed month
  day: number;      // day of month
  dayIndex: number; // 0=Mon … 6=Sun
  dateKey: string;  // "YYYY-MM-DD"
  weekId: string;   // ISO week of the local date
}

/** "Today" as the user's local calendar date. Single source of truth for
 *  every "is this today?" check: UTC getters would roll over to the next
 *  (or previous) day before local midnight in non-UTC timezones. */
export function getTodayLocal(now: Date = new Date()): TodayLocal {
  const year = now.getFullYear();
  const month0 = now.getMonth();
  const day = now.getDate();
  return {
    year,
    month0,
    day,
    dayIndex: (now.getDay() + 6) % 7,
    dateKey: `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    weekId: getWeekIdUTC(year, month0, day),
  };
}

/** Whether a day is after today: it can be planned, not completed. */
export function isFutureDay(
  day: { weekId: string; dayIndex: number },
  today: Pick<TodayLocal, "weekId" | "dayIndex"> = getTodayLocal()
): boolean {
  if (day.weekId !== today.weekId) return isWeekBefore(today.weekId, day.weekId);
  return day.dayIndex > today.dayIndex;
}
