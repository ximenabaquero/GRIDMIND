import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { DAY_ABBREVIATIONS } from "@/app/features/grid/gridLabels";

// How the days of a task "en bucle" are written and picked.

/** One letter per day, Monday first. The X is miércoles, as Spanish calendars write it. */
export const DAY_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS = [0, 1, 2, 3, 4];

/** The days of a rule in a few words: "todos los días", "cada lunes", "lun a vie",
 *  "lun, mié y vie". `days`: 0 = Monday … 6 = Sunday, in order. */
export function describeDays(days: readonly number[]): string {
  if (days.length === 0) return "ningún día";
  if (days.length === 7) return "todos los días";
  if (days.length === 1) return `cada ${DAY_NAMES[days[0]]}`;
  const names = days.map((day) => DAY_ABBREVIATIONS[day]);
  const inARow = days.every((day, i) => i === 0 || day === days[i - 1] + 1);
  if (inARow && days.length >= 3) return `${names[0]} a ${names[names.length - 1]}`;
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}
