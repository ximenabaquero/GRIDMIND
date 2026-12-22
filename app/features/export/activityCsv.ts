import type { CellStatus, Item, Reflection } from "@/app/lib/types";
import type { ExportData, ExportedCell } from "./exportData";

// The activity sheet: gridmind-actividad-YYYY-MM-DD.csv. Pure (see __tests__).
//
// A standard CSV (RFC 4180): comma between fields, CRLF after every row, and a field with
// a comma, a quote or a line break goes between quotes, with its quotes doubled. It starts
// with a UTF-8 byte order mark: without it Excel reads the accents as Latin-1.

/** U+FEFF: as the first character of a UTF-8 file, its bytes (EF BB BF) are the BOM. */
export const CSV_BOM = "\uFEFF";
const ROW_END = "\r\n";

/** A number is written as it is; a text is escaped; null is an empty field. */
export type CsvValue = string | number | null;

/** A spreadsheet runs a field that starts with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r\n]/;

/** Makes a text harmless for a spreadsheet: with a leading apostrophe it is shown as
 *  text instead of being run (a note such as "=HYPERLINK(…)" or "+57 300…"). */
export function neutralizeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

export function escapeCsvField(value: CsvValue): string {
  if (value === null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = neutralizeFormula(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The whole file: BOM, then one line per row. */
export function toCsv(rows: CsvValue[][]): string {
  return CSV_BOM + rows.map((row) => row.map(escapeCsvField).join(",") + ROW_END).join("");
}

export const ACTIVITY_COLUMNS = ["Fecha", "Track", "Estado", "Minutos", "Métrica", "Nota", "Resumen de tareas"];

/** The same words the grid uses for a cell (app/features/grid/gridLabels.ts). */
const STATUS_LABELS: Record<CellStatus, string> = {
  done: "Completado",
  "in-progress": "En progreso",
  empty: "Pendiente",
  ghost: "No completado",
};

/** "2/3: [x] Leer cap. 6; [x] Taller; [ ] Quiz". Empty without tasks. */
export function summarizeItems(items: Item[] | null): string {
  if (!items?.length) return "";
  const done = items.filter((item) => item.done).length;
  // One line per day: a task's own line breaks and repeated spaces become one space.
  const list = items.map((item) => `${item.done ? "[x]" : "[ ]"} ${String(item.text ?? "").replace(/\s+/g, " ").trim()}`);
  return `${done}/${items.length}: ${list.join("; ")}`;
}

function hasReflection(reflection: Reflection | null): boolean {
  if (!reflection) return false;
  return (
    !!reflection.notes?.trim() ||
    typeof reflection.metric === "number" ||
    !!reflection.feeling ||
    typeof reflection.rating === "number"
  );
}

/** Whether a day goes in the sheet: it is done or in progress, or it has something saved
 *  (tasks, a session, a note or a metric). An "empty" or "ghost" cell with nothing in it
 *  is left out: it is only the mark of a day that was unmarked or missed, and only some
 *  of those days have a row, so listing them would look like a complete record. */
export function hasActivity(cell: ExportedCell): boolean {
  if (cell.status === "done" || cell.status === "in-progress") return true;
  return !!cell.items?.length || !!cell.session || hasReflection(cell.reflection);
}

/** One row per day with activity, in the order of `data.cells` (by day, then by track). */
export function buildActivityRows(data: Pick<ExportData, "tracks" | "cells">): CsvValue[][] {
  const trackNames = new Map(data.tracks.map((track) => [track.id, track.name]));
  return data.cells.filter(hasActivity).map((cell) => {
    const seconds = cell.session?.duration;
    const metric = cell.reflection?.metric;
    return [
      cell.date ?? "",
      trackNames.get(cell.trackId) ?? cell.trackId,
      STATUS_LABELS[cell.status] ?? String(cell.status),
      // Whole minutes: a spreadsheet set to a decimal comma doesn't read "12.5" as a number.
      typeof seconds === "number" ? Math.round(seconds / 60) : null,
      typeof metric === "number" ? metric : null,
      cell.reflection?.notes?.trim() ?? "",
      summarizeItems(cell.items),
    ];
  });
}

export function buildActivityCsv(data: Pick<ExportData, "tracks" | "cells">): string {
  return toCsv([ACTIVITY_COLUMNS, ...buildActivityRows(data)]);
}

/** `dateKey` is the user's local date, "YYYY-MM-DD" (getTodayLocal().dateKey). */
export function activityFileName(dateKey: string): string {
  return `gridmind-actividad-${dateKey}.csv`;
}
