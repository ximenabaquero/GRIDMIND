import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/app/lib/types";
import type { ScannedTask } from "@/app/features/scanner/scannedTasks";

// The real queries and the real grid store over a fake Supabase client, as in
// saveScannedTasks.test.ts: a table of cells and save_cell_items.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  failReads: false,
  /** A stalled connection: the reads never answer. */
  stallReads: false,
  /** The weeks asked for, one entry per query. */
  reads: [] as unknown[][],
  /** A slow network: the writes wait for it. */
  hold: undefined as Promise<void> | undefined,
}));

vi.mock("@/app/lib/supabase", () => {
  const select = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      in: (column: string, values: unknown[]) => {
        db.reads.push(values);
        filters.push((r) => values.includes(r[column]));
        return query;
      },
      then: (resolve: (answer: unknown) => void) => {
        if (db.stallReads) return;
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
    await db.hold;
    const id = a.p_id as string;
    const row: Row = {
      session: null,
      reflection: null,
      completed_at: null,
      ...db.rows.get(id),
      id,
      user_id: "user-1",
      track_id: a.p_track_id,
      week_id: a.p_week_id,
      day_index: a.p_day_index,
      status: a.p_status ?? db.rows.get(id)?.status ?? "empty",
      items: a.p_items,
    };
    db.rows.set(id, row);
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

const { readStoredTasks } = await import("@/app/features/scanner/storedCells");
const { saveScannedTasks } = await import("@/app/features/scanner/saveScannedTasks");
const { isRepeated, toScanRows } = await import("@/app/features/scanner/scanRows");
const { useGridStore } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");

const W51_SAT = "uni_2026-W51_5"; // 2026-12-19
const W52_MON = "uni_2026-W52_0"; // 2026-12-21
const items = (...texts: string[]): Item[] => texts.map((text) => ({ id: text, text, done: false }));

function put(id: string, stored: Item[]) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "in-progress", completed_at: null, session: null, items: stored, reflection: null,
  });
}
const task = (text: string, changes: Partial<ScannedTask> = {}): ScannedTask => ({
  text, trackId: "uni", date: "2026-12-19", done: false, ...changes,
});

describe("readStoredTasks", () => {
  beforeEach(() => {
    db.rows.clear();
    db.failReads = false;
    db.stallReads = false;
    db.reads = [];
    db.hold = undefined;
    useTrackStore.setState({ tracks: [{ id: "uni", config: { kind: "task-based" } }] as never });
    // The grid shows another week: it knows nothing about these cells.
    useGridStore.setState({ weekId: "2026-W40", cells: {}, loading: false });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reads the weeks of the tasks, one query each, whatever week the grid shows", async () => {
    put(W51_SAT, items("Leer capítulo 6"));
    put(W52_MON, items("Repasar"));
    put("uni_2026-W45_2", items("De otra semana"));

    const stored = await readStoredTasks([task("a"), task("b"), task("c", { date: "2026-12-21" })]);

    expect(db.reads).toEqual([["2026-W51"], ["2026-W52"]]);
    expect([...(stored?.keys() ?? [])]).toEqual([W51_SAT, W52_MON]);
    expect(isRepeated(task("leer CAPITULO 6"), stored)).toBe(true);
    expect(isRepeated(task("repasar", { date: "2026-12-21" }), stored)).toBe(true);
    expect(isRepeated(task("De otra semana", { date: "2026-11-04" }), stored)).toBe(false);
  });

  it("asks nothing when the photo had no tasks", async () => {
    expect((await readStoredTasks([]))?.size).toBe(0);
    expect(db.reads).toEqual([]);
  });

  it("scanning the same sheet again leaves out what the first time added", async () => {
    const sheet = [task("Leer capítulo 6"), task("Repasar apuntes", { date: "2026-12-21" })];
    const first = toScanRows(sheet, await readStoredTasks(sheet));
    expect(first.map((row) => row.include)).toEqual([true, true]);
    await saveScannedTasks(first);

    const again = [task("leer capitulo 6"), task("REPASAR  APUNTES", { date: "2026-12-21" }), task("Una nueva")];
    const second = toScanRows(again, await readStoredTasks(again));
    expect(second.map((row) => row.include)).toEqual([false, false, true]);
  });

  it("a task just typed in the day, still being saved, counts", async () => {
    put(W51_SAT, items("Estudiar parcial"));
    let release = () => {};
    db.hold = new Promise((resolve) => (release = resolve));
    const day = { id: W51_SAT, trackId: "uni", weekId: "2026-W51", dayIndex: 5, status: "in-progress" as const };
    const edit = useGridStore
      .getState()
      .editTasks({ ...day, items: items("Estudiar parcial") }, (list) => [...list, ...items("Recién escrita")]);

    const reading = readStoredTasks([task("recien escrita")]);
    await new Promise((resolve) => setTimeout(resolve));
    // It waits for the write: reading now would miss the task.
    expect(db.reads).toEqual([]);
    release();
    const [stored] = await Promise.all([reading, edit]);

    expect(isRepeated(task("recien escrita"), stored)).toBe(true);
    expect(toScanRows([task("recien escrita")], stored)[0].include).toBe(false);
  });

  it("when the stored tasks can't be read the review goes on, with every task included", async () => {
    put(W51_SAT, items("Leer capítulo 6"));
    db.failReads = true;
    const tasks = [task("Leer capítulo 6"), task("Otra")];

    const stored = await readStoredTasks(tasks);

    expect(stored).toBeNull();
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(toScanRows(tasks, stored).map((row) => row.include)).toEqual([true, true]);
    expect(tasks.some((t) => isRepeated(t, stored))).toBe(false);
  });

  it("gives up on a stalled read instead of holding the review", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    db.stallReads = true;
    const reading = readStoredTasks([task("Leer capítulo 6")]);
    await vi.advanceTimersByTimeAsync(7_999);
    await expect(Promise.race([reading, "waiting"])).resolves.toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    await expect(reading).resolves.toBeNull();
  });
});
