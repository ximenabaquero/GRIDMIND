import type { Cell, CellStatus, Track } from "@/app/lib/types";
import { getWeekDates } from "@/app/lib/types";
import type { CellSessionState } from "./GridCell";

/** Column headers, Mon…Sun. WeekNav shows them in capitals (CSS). */
export const DAY_ABBREVIATIONS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const MONTH_ABBREVIATIONS = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];

const STATUS_TEXT: Record<CellStatus, string> = {
  done: "completado",
  "in-progress": "en progreso",
  empty: "pendiente",
  ghost: "no completado",
};

const SESSION_TEXT: Record<NonNullable<CellSessionState>, string> = {
  running: "sesión en curso",
  paused: "sesión en pausa",
};

// The dates of a week are UTC midnights (getWeekDates): everything here reads them
// with UTC getters, local ones would say the day before in Bogotá.

/** The week as a date range: "14–20 dic 2026", "30 nov – 6 dic 2026". A week across
 *  New Year shows the year it ends in ("28 dic – 3 ene 2027"), so that it fits next
 *  to the controls on a phone. */
export function formatWeekRange(weekId: string): string {
  const dates = getWeekDates(weekId);
  const start = dates[0];
  const end = dates[6];
  const endText = `${end.getUTCDate()} ${MONTH_ABBREVIATIONS[end.getUTCMonth()]} ${end.getUTCFullYear()}`;
  return start.getUTCMonth() === end.getUTCMonth()
    ? `${start.getUTCDate()}–${endText}`
    : `${start.getUTCDate()} ${MONTH_ABBREVIATIONS[start.getUTCMonth()]} – ${endText}`;
}

/** The metric saved in a cell with the track's unit, if it has one: "92 BPM", "92".
 *  null when there is none. */
export function formatMetric(track: Track, cell: Cell): string | null {
  const metric = cell.reflection?.metric;
  if (!metric) return null;
  // Legacy configs may have no reflectionFields.
  const unit = track.config.reflectionFields?.metricLabel?.trim();
  return unit ? `${metric} ${unit}` : String(metric);
}

/** What a screen reader says for a cell: "Guitarra, lunes 14, completado, 92 BPM". */
export function cellAriaLabel({
  trackName,
  date,
  status,
  metric,
  sessionState = null,
}: {
  trackName: string;
  /** UTC midnight of the cell's day, as returned by getWeekDates. */
  date: Date;
  status: CellStatus;
  /** See formatMetric. */
  metric?: string | null;
  sessionState?: CellSessionState;
}): string {
  const day = `${DAY_NAMES[(date.getUTCDay() + 6) % 7]} ${date.getUTCDate()}`;
  return [trackName, day, STATUS_TEXT[status], metric, sessionState && SESSION_TEXT[sessionState]]
    .filter(Boolean)
    .join(", ");
}
