import { getDayIndexUTC, getWeekIdUTC } from "@/app/lib/types";
import type { Item } from "@/app/lib/types";
import { parseDateKey } from "@/app/features/calendar/dateLabels";
import { nanoid } from "@/app/lib/nanoid";
import { hasStoredTask } from "./duplicates";
import type { StoredTasks } from "./duplicates";
import { isDateKey } from "./scanPayload";
import { cleanTaskText } from "./scannedTasks";
import type { ScannedTask } from "./scannedTasks";

/** A detected task while the user reviews it. */
export interface ScanRow extends ScannedTask {
  /** Also the id of the item it is saved as, so saving it twice is noticed (appendItems). */
  id: string;
  include: boolean;
}

/** The cell of a track on a day ("YYYY-MM-DD", a real date). */
export function cellOf(trackId: string, date: string): Pick<CellAddition, "cellId" | "weekId" | "dayIndex"> {
  const [y, m0, d] = parseDateKey(date);
  const weekId = getWeekIdUTC(y, m0, d);
  const dayIndex = getDayIndexUTC(y, m0, d);
  return { cellId: `${trackId}_${weekId}_${dayIndex}`, weekId, dayIndex };
}

/** True when the task's track already has, on that day, one that reads the same
 *  (duplicates.ts). Nothing is repeated when `stored` is null (it couldn't be
 *  read), nor on a day of a week that wasn't read. */
export function isRepeated(task: ScannedTask, stored: StoredTasks | null): boolean {
  if (!stored || !isDateKey(task.date)) return false;
  return hasStoredTask(stored, cellOf(task.trackId, task.date).cellId, task.text);
}

/** The repeated tasks start left out: the user may still include them. It is
 *  decided here, once; later changes to a row don't move its checkbox. */
export function toScanRows(tasks: readonly ScannedTask[], stored: StoredTasks | null): ScanRow[] {
  return tasks.map((task) => ({ ...task, id: nanoid(), include: !isRepeated(task, stored) }));
}

/** False while the user has left it without text or without a real date. */
export function isRowComplete(row: ScanRow): boolean {
  return cleanTaskText(row.text) !== "" && isDateKey(row.date);
}

/** New items for one cell: a track on one day. */
export interface CellAddition {
  cellId: string;
  trackId: string;
  weekId: string;
  dayIndex: number;
  items: Item[];
}

/** Groups complete rows by cell. A save stores the whole checklist of a cell,
 *  so the tasks of the same track and day have to go in one write. */
export function groupByCell(rows: readonly ScanRow[], now: number): CellAddition[] {
  const byCell = new Map<string, CellAddition>();
  for (const row of rows) {
    const { cellId, weekId, dayIndex } = cellOf(row.trackId, row.date);
    let addition = byCell.get(cellId);
    if (!addition) {
      addition = { cellId, trackId: row.trackId, weekId, dayIndex, items: [] };
      byCell.set(cellId, addition);
    }
    const text = cleanTaskText(row.text);
    addition.items.push(
      row.done ? { id: row.id, text, done: true, completedAt: now } : { id: row.id, text, done: false }
    );
  }
  return [...byCell.values()];
}

/** The stored checklist with `added` at the end. An item that is already stored
 *  (its save went through but the answer was lost, and the user tried again) is
 *  updated in its place instead of added twice. */
export function appendItems(stored: readonly Item[] | undefined, added: readonly Item[]): Item[] {
  const existing = stored ?? [];
  const addedById = new Map(added.map((item) => [item.id, item]));
  const storedIds = new Set(existing.map((item) => item.id));
  return [
    ...existing.map((item) => addedById.get(item.id) ?? item),
    ...added.filter((item) => !storedIds.has(item.id)),
  ];
}
