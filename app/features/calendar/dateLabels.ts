import { getDayIndexUTC } from "@/app/lib/types";

// Spanish names of days and months. app/lib/types.ts has DAY_LABELS in English.
// Every function here takes plain calendar dates (a "YYYY-MM-DD" dateKey, or a
// year and a month), never a Date: no time zone can move them to another day.

/** In Cell.dayIndex order: 0 = lunes … 6 = domingo. */
export const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
export const DAY_ABBR = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];

const MONTH_NAMES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** "2026-12-19" → [2026, 11, 19]: the month is 0-indexed. */
export function parseDateKey(dateKey: string): [year: number, month0: number, day: number] {
  const [y, m, d] = dateKey.split("-").map(Number);
  return [y, m - 1, d];
}

/** "Diciembre de 2026" */
export function formatMonth(year: number, month0: number): string {
  const name = MONTH_NAMES[month0];
  return `${name[0].toUpperCase()}${name.slice(1)} de ${year}`;
}

/** "19 de diciembre de 2026" */
export function formatFullDate(dateKey: string): string {
  const [y, m0, d] = parseDateKey(dateKey);
  return `${d} de ${MONTH_NAMES[m0]} de ${y}`;
}

/** "sábado 19 de diciembre" */
export function formatDayAndMonth(dateKey: string): string {
  const [y, m0, d] = parseDateKey(dateKey);
  return `${DAY_NAMES[getDayIndexUTC(y, m0, d)]} ${d} de ${MONTH_NAMES[m0]}`;
}
