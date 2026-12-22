import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/app/lib/types";
import type { ScanRow } from "@/app/features/scanner/scanRows";

// The real queries and the real grid store run against this fake Supabase client: a
// table of cells, and save_cell_items as in
// supabase/migrations/20261221_04_cells_atomic_writes.sql.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  failReads: false,
  failWritesOf: new Set<string>(),
  /** The write is stored but its answer never arrives. */
  loseAnswerOf: new Set<string>(),
  /** A slow network: the writes wait for it. */
  hold: undefined as Promise<void> | undefined,
  writes: [] as Record<string, unknown>[],
}));

vi.mock("@/app/lib/supabase", () => {
  const select = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), query),
      then: (resolve: (answer: unknown) => void) =>
        resolve(
          db.failReads
            ? { data: null, error: new Error("offline") }
            : { data: [...db.rows.values()].filter((r) => filters.every((f) => f(r))), error: null }
        ),
    };
    return query;
  };
  const saveCellItems = async (a: Record<string, unknown>) => {
    const id = a.p_id as string;
    if (db.failWritesOf.has(id)) return { data: null, error: new Error("offline") };
    db.writes.push(a);
    await db.hold;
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

const { saveScannedTasks } = await import("@/app/features/scanner/saveScannedTasks");
const { useGridStore } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");

const W51_SAT = "uni_2026-W51_5"; // 2026-12-19
const W52_MON = "uni_2026-W52_0"; // 2026-12-21
const GUITAR_SAT = "guitar_2026-W51_5";
const oldItems: Item[] = [
  { id: "a", text: "Estudiar parcial", done: false },
  { id: "b", text: "Ejercicios 1-10", done: true, completedAt: 5 },
];
const session = { duration: 1800, startedAt: 7 };
const reflection = { metric: 104, notes: "bien" };

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
const row = (id: string, changes: Partial<ScanRow> = {}): ScanRow => ({
  id, include: true, text: `Tarea ${id}`, trackId: "uni", date: "2026-12-19", done: false, ...changes,
});
const itemIds = (cellId: string) => (db.rows.get(cellId)?.items as Item[] | null)?.map((i) => i.id);

describe("saveScannedTasks", () => {
  beforeEach(() => {
    db.rows.clear();
    db.failReads = false;
    db.failWritesOf.clear();
    db.loseAnswerOf.clear();
    db.hold = undefined;
    db.writes = [];
    const track = (id: string, kind: string) => ({ id, config: { kind } });
    useTrackStore.setState({
      tracks: [track("uni", "task-based"), track("gym", "task-based"), track("guitar", "session-based")] as never,
    });
    // The grid shows another week: it knows nothing about these cells.
    useGridStore.setState({ weekId: "2026-W40", cells: {}, loading: false });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("adds to the tasks a day already has: items, session and reflection survive", async () => {
    put(W51_SAT, { status: "in-progress", items: oldItems, reflection });
    put(GUITAR_SAT, { status: "done", completed_at: 9, items: oldItems, session, reflection });

    const outcome = await saveScannedTasks([row("1"), row("2", { done: true }), row("3", { trackId: "guitar" })]);

    expect([...outcome.savedIds].sort()).toEqual(["1", "2", "3"]);
    expect(db.rows.get(W51_SAT)).toMatchObject({ status: "in-progress", reflection });
    expect((db.rows.get(W51_SAT)?.items as Item[]).slice(0, 2)).toEqual(oldItems);
    expect(itemIds(W51_SAT)).toEqual(["a", "b", "1", "2"]);
    // A session track keeps its status and its session, whatever is added to its list.
    expect(db.rows.get(GUITAR_SAT)).toMatchObject({ status: "done", completed_at: 9, session, reflection });
    expect(itemIds(GUITAR_SAT)).toEqual(["a", "b", "3"]);
    // One write per cell, and none of them even mentions the session or the reflection.
    expect(db.writes).toHaveLength(2);
    expect(Object.keys(db.writes[0]).join()).not.toMatch(/session|reflection/);
  });

  it("saves tasks of several weeks, and the store follows them", async () => {
    put(W52_MON, { items: oldItems });
    await saveScannedTasks([row("1"), row("2", { date: "2026-12-21" }), row("3", { date: "2027-01-04" })]);
    expect(itemIds(W51_SAT)).toEqual(["1"]);
    expect(itemIds(W52_MON)).toEqual(["a", "b", "2"]);
    expect(itemIds("uni_2027-W01_0")).toEqual(["3"]);
    expect(useGridStore.getState().cells[W52_MON].items?.map((i) => i.id)).toEqual(["a", "b", "2"]);
  });

  it("writes nothing when the stored tasks can't be read", async () => {
    put(W51_SAT, { items: oldItems });
    db.failReads = true;
    await expect(saveScannedTasks([row("1"), row("2", { date: "2026-12-21" })])).rejects.toThrow("offline");
    expect(db.writes).toEqual([]);
    expect(itemIds(W51_SAT)).toEqual(["a", "b"]);
  });

  it("says which rows were saved when some days fail, so retrying the rest doesn't repeat any", async () => {
    put(W51_SAT, { items: oldItems });
    db.failWritesOf.add(W52_MON);
    const rows = [row("1"), row("2", { date: "2026-12-21" })];

    const first = await saveScannedTasks(rows);
    expect([...first.savedIds]).toEqual(["1"]);

    db.failWritesOf.clear();
    const second = await saveScannedTasks(rows.filter((r) => !first.savedIds.has(r.id)));
    expect([...second.savedIds]).toEqual(["2"]);
    expect(itemIds(W51_SAT)).toEqual(["a", "b", "1"]);
    expect(itemIds(W52_MON)).toEqual(["2"]);
  });

  it("a write that was stored but whose answer was lost isn't repeated on retry", async () => {
    put(W51_SAT, { items: oldItems });
    db.loseAnswerOf.add(W51_SAT);
    expect((await saveScannedTasks([row("1")])).savedIds.size).toBe(0);
    expect((await saveScannedTasks([row("1")])).savedIds.size).toBe(1);
    expect(itemIds(W51_SAT)).toEqual(["a", "b", "1"]);
  });

  it("a task just typed in the day, still being saved, isn't lost", async () => {
    put(W51_SAT, { items: oldItems });
    let release = () => {};
    db.hold = new Promise((resolve) => (release = resolve));
    const typed: Item = { id: "typed", text: "Recién escrita", done: false };
    const day = { id: W51_SAT, trackId: "uni", weekId: "2026-W51", dayIndex: 5, status: "in-progress" as const };
    const edit = useGridStore.getState().editTasks({ ...day, items: oldItems }, (items) => [...items, typed]);
    const scan = saveScannedTasks([row("1")]);
    await new Promise((resolve) => setTimeout(resolve));
    release();
    await Promise.all([edit, scan]);
    expect(itemIds(W51_SAT)).toEqual(["a", "b", "typed", "1"]);
  });

  it("reports the cells that stop being done, by the same rule as the day modal", async () => {
    put("gym_2026-W51_5", { status: "done", completed_at: 9 }); // a habit done without tasks
    put(W51_SAT, { status: "done", completed_at: 9, items: [oldItems[1]] });
    put(GUITAR_SAT, { status: "done", completed_at: 9, session });

    const pending = await saveScannedTasks([row("1", { trackId: "gym" }), row("2"), row("3", { trackId: "guitar" })]);
    expect(pending.reopenedCells).toBe(2);
    expect(db.rows.get("gym_2026-W51_5")?.status).not.toBe("done");
    expect(db.rows.get(W51_SAT)?.status).toBe("in-progress");
  });

  it("a done cell that only gets done tasks stays done", async () => {
    put("gym_2026-W51_5", { status: "done", completed_at: 9 });
    const outcome = await saveScannedTasks([row("1", { trackId: "gym", done: true })]);
    expect(outcome.reopenedCells).toBe(0);
    expect(db.rows.get("gym_2026-W51_5")?.status).toBe("done");
  });
});
