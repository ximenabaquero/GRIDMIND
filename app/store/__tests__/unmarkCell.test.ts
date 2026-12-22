import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, Track } from "@/app/lib/types";
import type { CellRef } from "@/app/db/queries/cells";
import { changedCells } from "@/app/lib/cellOverlay";
import { applyCellsToDoneIndex, computeStreaks, indexDoneCells } from "@/app/lib/streaks";
import { computeWeekStats } from "@/app/features/dashboard/Dashboard";

// Unmarking a day and reopening it with new tasks, through the store. The database is
// a map of rows with the same rules as the real writes: the columns left out of an
// upsert keep their value, and null erases them.
const db = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), fail: false }));

vi.mock("@/app/db/queries/cells", () => {
  const save = (ref: CellRef, fields: Record<string, unknown>) => {
    if (db.fail) throw new Error("offline");
    const row: Record<string, unknown> = { ...db.rows.get(ref.id) };
    Object.assign(row, { id: ref.id, trackId: ref.trackId, weekId: ref.weekId, dayIndex: ref.dayIndex });
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) row[key] = value ?? undefined;
    db.rows.set(ref.id, row);
    return row;
  };
  return {
    getCellsForWeek: vi.fn(),
    ghostifyWeek: vi.fn(),
    ghostifyAllPastWeeks: vi.fn(),
    getDoneCellsSince: vi.fn(),
    upsertCellFields: vi.fn(async (ref: CellRef, fields: Record<string, unknown>) => save(ref, fields)),
    saveCellItems: vi.fn(async (ref: CellRef, items: Item[], status: string | null) =>
      save(ref, { items, status: status ?? undefined })
    ),
  };
});
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

import { useGridStore } from "@/app/store/gridStore";
import { useTrackStore } from "@/app/store/trackStore";

const WEEK = "2026-W51";
const track = (id: string, kind: "task-based" | "session-based"): Track => ({
  id,
  name: id,
  color: "#10B981",
  icon: "💪",
  weeklyTarget: 1,
  config: { kind, reflectionLevel: "optional", reflectionFields: { hasNotes: true } },
  createdAt: 0,
  order: 0,
});
const TRACKS = [track("gym", "task-based"), track("guitar", "session-based")];
const item = (id: string, done: boolean): Item => ({ id, text: id, done });
const cellOf = (trackId: string, fields: Partial<Cell>): Cell => ({
  id: `${trackId}_${WEEK}_0`,
  trackId,
  weekId: WEEK,
  dayIndex: 0,
  status: "done",
  completedAt: 1,
  ...fields,
});

function seed(cell: Cell) {
  db.rows.set(cell.id, { ...cell });
  useGridStore.setState({ weekId: WEEK, cells: { [cell.id]: cell } });
  return cell;
}
const stored = (cell: Cell) => useGridStore.getState().cells[cell.id];

beforeEach(() => {
  db.rows.clear();
  db.fail = false;
  useTrackStore.setState({ tracks: TRACKS });
});

describe("gridStore.unmarkCell", () => {
  it("a day done without tasks goes back to empty, without completedAt", async () => {
    const cell = seed(cellOf("gym", {}));
    await useGridStore.getState().unmarkCell("gym", 0);
    expect(stored(cell).status).toBe("empty");
    expect(stored(cell).completedAt).toBeUndefined();
  });

  it("a day with every task checked goes to in-progress and keeps the tasks, unchecked", async () => {
    const cell = seed(cellOf("gym", { items: [item("a", true), item("b", true)] }));
    await useGridStore.getState().unmarkCell("gym", 0);
    expect(stored(cell).status).toBe("in-progress");
    expect(stored(cell).items?.map((i) => [i.text, i.done])).toEqual([["a", false], ["b", false]]);
  });

  it("a day with unchecked tasks goes to in-progress, tasks untouched", async () => {
    const items = [item("a", true), item("b", false)];
    const cell = seed(cellOf("gym", { items }));
    await useGridStore.getState().unmarkCell("gym", 0);
    expect(stored(cell)).toMatchObject({ status: "in-progress", items });
  });

  it("unmarks the day of the cell it is given, not the one of the displayed week", async () => {
    const cell = seed(cellOf("gym", {}));
    useGridStore.setState({ weekId: "2026-W52", cells: {} });
    await useGridStore.getState().unmarkCell("gym", 0, { cell });
    expect([...db.rows.keys()]).toEqual([cell.id]);
    expect(db.rows.get(cell.id)).toMatchObject({ weekId: WEEK, status: "empty" });
  });

  const record = { session: { duration: 1500, startedAt: 5 }, reflection: { metric: 92, notes: "bien" } };

  it("keeps the session and the notes unless asked to erase them", async () => {
    const cell = seed(cellOf("guitar", record));
    await useGridStore.getState().unmarkCell("guitar", 0);
    expect(stored(cell)).toMatchObject({ status: "empty", ...record });
  });

  it("erases them with clearRecord, never the checklist", async () => {
    const items = [item("a", true)];
    const cell = seed(cellOf("guitar", { ...record, items }));
    await useGridStore.getState().unmarkCell("guitar", 0, { clearRecord: true });
    expect(stored(cell)).toMatchObject({ status: "empty", items });
    expect(stored(cell).session).toBeUndefined();
    expect(stored(cell).reflection).toBeUndefined();
  });

  it("if the save fails, the day stays done and it rejects", async () => {
    const cell = seed(cellOf("guitar", record));
    db.fail = true;
    await expect(useGridStore.getState().unmarkCell("guitar", 0, { clearRecord: true })).rejects.toThrow("offline");
    expect(stored(cell)).toEqual(cell);
    expect(useGridStore.getState().savingCells).toEqual({});
  });

  it("the streak and the weekly summary go down", async () => {
    const cell = seed(cellOf("gym", {}));
    const before = useGridStore.getState().cells;
    const index = indexDoneCells([cell]);
    const today = { weekId: WEEK, dayIndex: 0 };
    expect(computeStreaks(index, TRACKS, WEEK).gym).toBe(1);
    expect(computeWeekStats(Object.values(before), TRACKS, WEEK, today).doneCells).toBe(1);

    await useGridStore.getState().unmarkCell("gym", 0);

    const after = useGridStore.getState().cells;
    // The same path useStreaks follows on every change of the store.
    expect(computeStreaks(applyCellsToDoneIndex(index, changedCells(before, after)), TRACKS, WEEK).gym).toBe(0);
    expect(computeWeekStats(Object.values(after), TRACKS, WEEK, today).doneCells).toBe(0);
  });
});

describe("tasks added to or removed from a done day", () => {
  const { saveTasks, saveTasksForWeek } = useGridStore.getState();

  it("an unchecked task reopens a day done without tasks (TrackTasksModal, ActivityModal)", async () => {
    const cell = seed(cellOf("gym", {}));
    await saveTasks("gym", 0, [item("new", false)]);
    expect(stored(cell).status).toBe("in-progress");
  });

  it("an unchecked task reopens a day whose tasks were all checked", async () => {
    const cell = seed(cellOf("gym", { items: [item("a", true)] }));
    await saveTasks("gym", 0, [item("a", true), item("new", false)]);
    expect(stored(cell).status).toBe("in-progress");
  });

  it("the same from the calendar, for a week the grid doesn't hold", async () => {
    const cell = cellOf("gym", {});
    useGridStore.setState({ weekId: "2026-W52", cells: {} });
    await saveTasksForWeek("gym", WEEK, 0, [item("new", false)], "done");
    expect(stored(cell).status).toBe("in-progress");
    await saveTasksForWeek("gym", WEEK, 0, [item("new", false), item("other", false)], "done");
    expect(stored(cell).status).toBe("in-progress");
  });

  it("removing every task leaves it empty", async () => {
    const cell = seed(cellOf("gym", { items: [item("a", true)] }));
    await saveTasks("gym", 0, []);
    expect(stored(cell)).toMatchObject({ status: "empty", items: [] });
  });

  it("the checklist of a session day never unmarks it", async () => {
    const cell = seed(cellOf("guitar", {}));
    await saveTasks("guitar", 0, [item("new", false)]);
    expect(stored(cell).status).toBe("done");
  });
});
