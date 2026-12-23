import { useGridStore } from "@/app/store/gridStore";
import { appendItems, groupByCell } from "./scanRows";
import type { ScanRow } from "./scanRows";
import { readStoredCells } from "./storedCells";

export interface SaveOutcome {
  /** Rows that are stored now: they must not be sent again. */
  savedIds: ReadonlySet<string>;
  /** Cells that were done and, with the new pending tasks, no longer are (cellStatus.ts). */
  reopenedCells: number;
}

/** Adds the rows to whatever their days already have.
 *
 *  A save stores the WHOLE checklist of a cell, so the stored one is read right
 *  before (storedCells.ts), after any change still on its way. If the read fails
 *  this rejects and nothing is written. After it, each cell is saved on its own:
 *  some may fail and others not (`savedIds`). */
export async function saveScannedTasks(rows: readonly ScanRow[]): Promise<SaveOutcome> {
  const additions = groupByCell(rows, Date.now());
  const stored = await readStoredCells(additions.map((a) => a.weekId));
  const { saveTasksForWeek } = useGridStore.getState();

  const savedIds = new Set<string>();
  let reopenedCells = 0;
  await Promise.all(
    additions.map(async ({ cellId, trackId, weekId, dayIndex, items }) => {
      const cell = stored.get(cellId);
      try {
        // With the list it started from: nothing is taken out of the day here, whatever the
        // grid shows for it (a task "en bucle" of a day to come is on screen and not stored).
        const before = cell?.items ?? [];
        const saved = await saveTasksForWeek(trackId, weekId, dayIndex, appendItems(cell?.items, items), cell?.status, before);
        for (const item of items) savedIds.add(item.id);
        if (cell?.status === "done" && saved.status !== "done") reopenedCells++;
      } catch (err) {
        console.error(`[saveScannedTasks] Failed to save cell ${cellId}:`, err);
      }
    })
  );
  return { savedIds, reopenedCells };
}
