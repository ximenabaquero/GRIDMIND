import type { Cell } from "@/app/lib/types";
import { getCellsForWeeks } from "@/app/db/queries/cells";
import { cellsSettled } from "@/app/store/gridStore";
import { indexStoredTasks } from "./duplicates";
import type { StoredTasks } from "./duplicates";
import { cellOf } from "./scanRows";
import type { ScannedTask } from "./scannedTasks";

// What the days of a scan already have. The grid store only holds the displayed
// week (and there a missing cell may just not have loaded), so it is read from
// the database.

/** The cells of those weeks as they are stored now, by id. A change still on its
 *  way (a task typed just before) goes first, or the read would miss it.
 *  One query per week: a single one for many weeks could go over Supabase's
 *  maximum of rows, and a cell cut from its result would look empty. */
export async function readStoredCells(weekIds: readonly string[]): Promise<Map<string, Cell>> {
  await cellsSettled();
  const weeks = await Promise.all([...new Set(weekIds)].map((weekId) => getCellsForWeeks([weekId])));
  return new Map(weeks.flat().map((cell) => [cell.id, cell]));
}

/** The check is a help, not a step of the scan: a stalled connection gives up
 *  after this and the tasks are shown without it. */
const CHECK_TIMEOUT_MS = 8_000;

/** The tasks stored in the weeks of `tasks`, to tell the repeated ones. Never
 *  rejects: null when they couldn't be read, and the review goes on without it. */
export async function readStoredTasks(tasks: readonly ScannedTask[]): Promise<StoredTasks | null> {
  if (tasks.length === 0) return new Map();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The read took too long")), CHECK_TIMEOUT_MS);
    });
    const weekIds = tasks.map((task) => cellOf(task.trackId, task.date).weekId);
    const cells = await Promise.race([readStoredCells(weekIds), timeout]);
    return indexStoredTasks(cells.values());
  } catch (err) {
    console.error("[readStoredTasks] Failed to read the stored tasks:", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
