import type { Cell } from "@/app/lib/types";
import { getCellsForWeeks } from "@/app/db/queries/cells";
import { cellsSettled, useGridStore } from "@/app/store/gridStore";
import { appendItems, groupByCell } from "./scanRows";
import type { ScanRow } from "./scanRows";

export interface SaveOutcome {
  /** Rows that are stored now: they must not be sent again. */
  savedIds: ReadonlySet<string>;
  /** Cells that were done and, with the new pending tasks, no longer are (cellStatus.ts). */
  reopenedCells: number;
}

/** Adds the rows to whatever their days already have.
 *
 *  A save stores the WHOLE checklist of a cell, so the stored one is read right
 *  before: the grid store only holds the displayed week, and there a missing
 *  cell may just not have loaded. A change still on its way (a task typed just
 *  before) goes first, or that read would miss it. If the read fails this
 *  rejects and nothing is written. After it, each cell is saved on its own: some may fail and
 *  others not (`savedIds`). */
export async function saveScannedTasks(rows: readonly ScanRow[]): Promise<SaveOutcome> {
  const additions = groupByCell(rows, Date.now());
  await cellsSettled();
  const stored = await readStoredCells(additions.map((a) => a.weekId));
  const { saveTasksForWeek } = useGridStore.getState();

  const savedIds = new Set<string>();
  let reopenedCells = 0;
  await Promise.all(
    additions.map(async ({ cellId, trackId, weekId, dayIndex, items }) => {
      const cell = stored.get(cellId);
      try {
        const saved = await saveTasksForWeek(trackId, weekId, dayIndex, appendItems(cell?.items, items), cell?.status);
        for (const item of items) savedIds.add(item.id);
        if (cell?.status === "done" && saved.status !== "done") reopenedCells++;
      } catch (err) {
        console.error(`[saveScannedTasks] Failed to save cell ${cellId}:`, err);
      }
    })
  );
  return { savedIds, reopenedCells };
}

/** One query per week: a single one for many weeks could go over Supabase's
 *  maximum of rows, and a cell cut from its result would look empty. */
async function readStoredCells(weekIds: string[]): Promise<Map<string, Cell>> {
  const weeks = await Promise.all([...new Set(weekIds)].map((weekId) => getCellsForWeeks([weekId])));
  return new Map(weeks.flat().map((cell) => [cell.id, cell]));
}
