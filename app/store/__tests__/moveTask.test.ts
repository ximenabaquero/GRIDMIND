import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item } from "@/app/lib/types";

// The real queries and the real grid store run against this fake Supabase client: a
// table of cells, and save_cell_items as in
// supabase/migrations/20261221_04_cells_atomic_writes.sql.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  reads: 0,
  failReads: false,
  /** How many of the next writes of a cell fail without being stored, by cell id. */
  failWritesOf: new Map<string, number>(),
  /** The write is stored but its answer never arrives. */
  loseAnswerOf: new Set<string>(),
  /** The writes that reached the server, in order. */
  writes: [] as Record<string, unknown>[],
}));

vi.mock("@/app/lib/supabase", () => {
  const select = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), query),
      then: (resolve: (answer: unknown) => void) => {
        db.reads++;
        resolve(
          db.failReads
            ? { data: null, error: new Error("offline") }
            : { data: [...db.rows.values()].filter((r) => filters.every((f) => f(r))), error: null }
        );
      },
    };
    return query;
  };
  const saveCellItems = async (a: Record<string, unknown>) => {
    const id = a.p_id as string;
    const failures = db.failWritesOf.get(id) ?? 0;
    if (failures > 0) {
      db.failWritesOf.set(id, failures - 1);
      return { data: null, error: new Error("offline") };
    }
    db.writes.push(a);
    const prev = db.rows.get(id);
    const row: Row = {
      session: null,
      reflection: null,
      completed_at: null,
      ...prev,
      id,
      user_id: "user-1",
      track_id: a.p_track_id,
      week_id: a.p_week_id,
      day_index: a.p_day_index,
      status: a.p_status ?? prev?.status ?? "empty",
      items: a.p_items,
    };
    db.rows.set(id, row);
    if (db.loseAnswerOf.delete(id)) return { data: null, error: new Error("connection lost") };
    return { data: row, error: null };
  };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } }, error: null }) },
      from: () => ({ select }),
      rpc: (_name: string, args: Record<string, unknown>) => saveCellItems(args),
    },
  };
});

const { MOVE_TASK_COPIED_ERROR, MOVE_TASK_ERROR, useGridStore } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");
const { useToastStore } = await import("@/app/store/toastStore");

// Saturday 2026-12-19 is day 5 of 2026-W51.
const THU = "2026-12-17";
const SAT = "2026-12-19";
const NEXT_MON = "2026-12-21";
const UNI_THU = "uni_2026-W51_3";
const UNI_SAT = "uni_2026-W51_5";
const UNI_NEXT_MON = "uni_2026-W52_0";

const task: Item = { id: "t", text: "Parcial física", done: false };
const done: Item = { id: "d", text: "Resumen", done: true, completedAt: 5 };
const other: Item = { id: "o", text: "Ejercicios", done: false };

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
const stored = (id: string) => db.rows.get(id);
const itemIds = (id: string) => ((stored(id)?.items as Item[] | null) ?? []).map((i) => i.id);
const shownIds = (id: string) => (useGridStore.getState().cells[id]?.items ?? []).map((i) => i.id);
const writtenCells = () => db.writes.map((w) => w.p_id);
const toasts = () => useToastStore.getState().toasts.flatMap((t) => [t.message, ...t.grouped]);
const move = (from: string, to: string, itemId = "t", seen?: { from?: Cell; to?: Cell }) =>
  useGridStore.getState().moveTask("uni", from, to, itemId, seen);

/** The grid shows 2026-W51, loaded: the rows the table has for it. */
function showWeek51() {
  const cells: Record<string, Cell> = {};
  for (const row of db.rows.values()) {
    if (row.week_id !== "2026-W51") continue;
    cells[row.id] = {
      id: row.id,
      trackId: row.track_id as string,
      weekId: "2026-W51",
      dayIndex: row.day_index as number,
      status: row.status as Cell["status"],
      items: (row.items as Item[] | null) ?? undefined,
    };
  }
  useGridStore.setState({ weekId: "2026-W51", cells, loading: false, loadError: null });
}

describe("moveTask", () => {
  beforeEach(() => {
    db.rows.clear();
    db.reads = 0;
    db.failReads = false;
    db.failWritesOf.clear();
    db.loseAnswerOf.clear();
    db.writes = [];
    const track = (id: string, kind: string) => ({ id, config: { kind } });
    useTrackStore.setState({ tracks: [track("uni", "task-based"), track("guitar", "session-based")] as never });
    useGridStore.setState({ weekId: "2026-W40", cells: {}, loading: false, loadError: null });
    useToastStore.setState({ toasts: [] });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("takes the task out of its day and adds it at the end of the other one, whose row may not exist", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "done", completed_at: 9, items: [done] });
    showWeek51();

    expect(await move(THU, SAT)).toBe(true);
    expect(itemIds(UNI_THU)).toEqual(["d"]);
    expect(itemIds(UNI_SAT)).toEqual(["d", "t"]);
    expect((stored(UNI_SAT)?.items as Item[])[1]).toEqual(task);
    // Both days follow their lists: the one it left has everything checked, and the one
    // it went to has something to do again.
    expect(stored(UNI_THU)?.status).toBe("done");
    expect(stored(UNI_SAT)?.status).toBe("in-progress");
    // The day that receives it is stored first: the task is never in neither.
    expect(writtenCells()).toEqual([UNI_SAT, UNI_THU]);
    // The grid has both days as they were stored.
    expect(shownIds(UNI_THU)).toEqual(["d"]);
    expect(shownIds(UNI_SAT)).toEqual(["d", "t"]);
    expect(toasts()).toEqual([]);

    // To a day without a row, leaving its own day without tasks.
    expect(await move(SAT, "2026-12-20")).toBe(true);
    expect(itemIds("uni_2026-W51_6")).toEqual(["t"]);
    expect(stored("uni_2026-W51_6")).toMatchObject({ status: "in-progress", week_id: "2026-W51", day_index: 6 });
    expect(stored(UNI_SAT)?.status).toBe("done");
    expect(await move("2026-12-20", THU)).toBe(true);
    expect(stored("uni_2026-W51_6")).toMatchObject({ status: "empty", items: [] });
    expect(db.reads).toBe(0);
  });

  it("reads the week of a day the store doesn't hold, and keeps what that day has", async () => {
    put(UNI_THU, { status: "in-progress", items: [task] });
    put(UNI_NEXT_MON, { status: "in-progress", items: [other], reflection: { notes: "repasar" } });
    showWeek51();

    expect(await move(THU, NEXT_MON)).toBe(true);
    expect(db.reads).toBe(1);
    expect(itemIds(UNI_NEXT_MON)).toEqual(["o", "t"]);
    expect(stored(UNI_NEXT_MON)).toMatchObject({ status: "in-progress", reflection: { notes: "repasar" } });
    expect(stored(UNI_THU)).toMatchObject({ status: "empty", items: [] });
    // The store follows a day of a week it doesn't show too.
    expect(shownIds(UNI_NEXT_MON)).toEqual(["o", "t"]);
  });

  it("doesn't read the days the caller has seen", async () => {
    put(UNI_THU, { status: "in-progress", items: [task] });
    put(UNI_NEXT_MON, { status: "in-progress", items: [other] });
    // The grid is on another week: the store holds neither day.
    const cell = (id: string, items: Item[]): Cell => {
      const [trackId, weekId, dayIndex] = id.split("_");
      return { id, trackId, weekId, dayIndex: Number(dayIndex), status: "in-progress", items };
    };

    const seen = { from: cell(UNI_THU, [task]), to: cell(UNI_NEXT_MON, [other]) };
    expect(await move(THU, NEXT_MON, "t", seen)).toBe(true);
    expect(db.reads).toBe(0);
    expect(itemIds(UNI_THU)).toEqual([]);
    expect(itemIds(UNI_NEXT_MON)).toEqual(["o", "t"]);
  });

  it("writes nothing when a day can't be read, or the task isn't in its day", async () => {
    put(UNI_THU, { status: "in-progress", items: [task] });
    db.failReads = true;
    expect(await move(THU, NEXT_MON)).toBe(false);
    expect(toasts()).toEqual([MOVE_TASK_ERROR]);

    db.failReads = false;
    useToastStore.setState({ toasts: [] });
    expect(await move(THU, NEXT_MON, "missing")).toBe(false);
    expect(await move(THU, THU)).toBe(false);
    expect(db.writes).toEqual([]);
    expect(toasts()).toEqual([]);
    expect(itemIds(UNI_THU)).toEqual(["t"]);
  });

  it("leaves the task in its day when the other day can't be stored", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "done", completed_at: 9, items: [done] });
    showWeek51();
    db.failWritesOf.set(UNI_SAT, 1);

    expect(await move(THU, SAT)).toBe(false);
    expect(db.writes).toEqual([]);
    expect(itemIds(UNI_THU)).toEqual(["t", "d"]);
    // The grid is back to what is stored, in both days.
    expect(shownIds(UNI_THU)).toEqual(["t", "d"]);
    expect(shownIds(UNI_SAT)).toEqual(["d"]);
    expect(useGridStore.getState().cells[UNI_SAT].status).toBe("done");
    expect(toasts()).toEqual([MOVE_TASK_ERROR]);
  });

  it("undoes the move when the task can't be taken out of its day", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "done", completed_at: 9, items: [done] });
    showWeek51();
    db.failWritesOf.set(UNI_THU, 1);

    expect(await move(THU, SAT)).toBe(false);
    // Added to the other day, not taken out of its own; then its own stored as it was,
    // and only then taken out of the other one.
    expect(writtenCells()).toEqual([UNI_SAT, UNI_THU, UNI_SAT]);
    expect(itemIds(UNI_THU)).toEqual(["t", "d"]);
    expect(itemIds(UNI_SAT)).toEqual(["d"]);
    expect(stored(UNI_THU)?.status).toBe("in-progress");
    expect(stored(UNI_SAT)?.status).toBe("done");
    expect(shownIds(UNI_THU)).toEqual(["t", "d"]);
    expect(shownIds(UNI_SAT)).toEqual(["d"]);
    expect(toasts()).toEqual([MOVE_TASK_ERROR]);
  });

  it("keeps the only copy when the write that takes it out is stored but its answer is lost", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "in-progress", items: [other] });
    showWeek51();
    db.loseAnswerOf.add(UNI_THU);

    expect(await move(THU, SAT)).toBe(false);
    // The server had already taken it out of its day: it is stored there again before
    // it is taken out of the other one.
    expect(writtenCells()).toEqual([UNI_SAT, UNI_THU, UNI_THU, UNI_SAT]);
    expect(itemIds(UNI_THU)).toEqual(["t", "d"]);
    expect(itemIds(UNI_SAT)).toEqual(["o"]);
    expect(toasts()).toEqual([MOVE_TASK_ERROR]);
  });

  it("leaves the task in both days, and says so, when the move can't be undone either", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "in-progress", items: [other] });
    showWeek51();
    db.failWritesOf.set(UNI_THU, 2);

    expect(await move(THU, SAT)).toBe(false);
    expect(writtenCells()).toEqual([UNI_SAT]);
    expect(itemIds(UNI_THU)).toEqual(["t", "d"]);
    expect(itemIds(UNI_SAT)).toEqual(["o", "t"]);
    expect(toasts()).toEqual([MOVE_TASK_COPIED_ERROR]);

    // Moving it again finishes the move: it isn't added twice.
    useToastStore.setState({ toasts: [] });
    expect(await move(THU, SAT)).toBe(true);
    expect(itemIds(UNI_THU)).toEqual(["d"]);
    expect(itemIds(UNI_SAT)).toEqual(["o", "t"]);
    expect(toasts()).toEqual([]);
  });

  it("starts from the newest list of each day: a change made meanwhile isn't lost", async () => {
    put(UNI_THU, { status: "in-progress", items: [task, done] });
    put(UNI_SAT, { status: "in-progress", items: [other] });
    showWeek51();
    const { editTasks, cells } = useGridStore.getState();

    // Both are queued before the move's own writes of those days.
    const added = editTasks(cells[UNI_SAT], (items) => [...items, { id: "n", text: "Nueva", done: false }]);
    const moved = move(THU, SAT);
    const more = editTasks(cells[UNI_THU], (items) => [...items, { id: "m", text: "Otra", done: false }]);
    await Promise.all([added, moved, more]);

    expect(await moved).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["o", "n", "t"]);
    expect(itemIds(UNI_THU)).toEqual(["d", "m"]);
  });

  it("never changes the status of the days of a session track", async () => {
    const GUITAR_THU = "guitar_2026-W51_3";
    const GUITAR_SAT = "guitar_2026-W51_5";
    const session = { duration: 1800, startedAt: 7 };
    put(GUITAR_THU, { status: "done", completed_at: 9, items: [task], session });
    showWeek51();

    expect(await useGridStore.getState().moveTask("guitar", THU, SAT, "t")).toBe(true);
    expect(stored(GUITAR_THU)).toMatchObject({ status: "done", completed_at: 9, items: [], session });
    expect(stored(GUITAR_SAT)).toMatchObject({ status: "empty", items: [task] });
    expect(db.writes.map((w) => w.p_status)).toEqual([null, null]);
    // No write even mentions the session or the reflection.
    expect(Object.keys(db.writes[0]).join()).not.toMatch(/session|reflection/);
  });
});
