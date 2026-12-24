import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, Track } from "@/app/lib/types";

// The real queries and the real grid store run against this fake Supabase client: a table
// of cells, and save_cell_items as in supabase/migrations/20261221_04_cells_atomic_writes.sql.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  /** Who is signed in. null: nobody. */
  userId: "user-1" as string | null,
  reads: 0,
  /** How many of the next writes fail without being stored. */
  failWrites: 0,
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
        resolve({ data: [...db.rows.values()].filter((r) => filters.every((f) => f(r))), error: null });
      },
    };
    return query;
  };
  const saveCellItems = async (a: Record<string, unknown>) => {
    const id = a.p_id as string;
    if (db.failWrites > 0) {
      db.failWrites--;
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
    return { data: row, error: null };
  };
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: db.userId ? { user: { id: db.userId } } : null }, error: null }),
      },
      from: () => ({ select }),
      rpc: (_name: string, args: Record<string, unknown>) => saveCellItems(args),
    },
  };
});

const { useGridStore } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");
const { useToastStore } = await import("@/app/store/toastStore");
const { instanceId } = await import("@/app/lib/repeats");
const {
  forgetTaskTrash,
  hydrateTaskTrash,
  NO_TRACK_ERROR,
  onTaskRestored,
  refreshTaskTrash,
  resetTaskTrash,
  RESTORE_ERROR,
  restoreTrashed,
  sweepTaskTrash,
  taskDeleted,
  TOO_LATE_ERROR,
  TRASH_KEY,
  trashTask,
  UNDO_MS,
  useTaskTrash,
} = await import("@/app/features/task-trash/trashStore");

// Saturday 2026-12-19, 11:00 in Bogotá. It is day 5 of 2026-W51.
const NOW = Date.parse("2026-12-19T16:00:00Z");
const HOUR = 60 * 60 * 1000;
const WEEK = "2026-W51";
const SAT = { trackId: "uni", weekId: WEEK, dayIndex: 5 };
const UNI_SAT = "uni_2026-W51_5";
const KEY = `${TRASH_KEY}:user-1`;

const a: Item = { id: "a", text: "Parcial física", done: false };
const b: Item = { id: "b", text: "Resumen", done: true, completedAt: 5 };
const c: Item = { id: "c", text: "Ejercicios", done: false };

const track = (id: string, name: string, kind: "task-based" | "session-based", extra: Partial<Track["config"]> = {}): Track => ({
  id,
  name,
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind, reflectionLevel: "none", reflectionFields: {}, ...extra },
});
const uni = track("uni", "Universidad", "task-based");
const guitar = track("guitar", "Guitarra", "session-based");

/** The storage of a device. */
function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    /** Refuses every write, as a browser with its storage full or blocked. */
    refuse: false,
    getItem: (key: string) => data.get(key) ?? null,
    setItem(key: string, value: string) {
      if (this.refuse) throw new Error("QuotaExceededError");
      data.set(key, value);
    },
    removeItem: (key: string) => void data.delete(key),
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
  };
}
let storage: ReturnType<typeof fakeStorage>;

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
const storedDay = (id: string) => db.rows.get(id);
const itemIds = (id: string) => ((storedDay(id)?.items as Item[] | null) ?? []).map((i) => i.id);
const shownIds = (id: string) => (useGridStore.getState().cells[id]?.items ?? []).map((i) => i.id);
const toasts = () => useToastStore.getState().toasts.flatMap((t) => [t.message, ...t.grouped]);
const entries = () => useTaskTrash.getState().entries;
const savedOnDevice = (key = KEY) => JSON.parse(storage.data.get(key) ?? "null") as unknown;
const tick = () => vi.advanceTimersByTimeAsync(0);

/** The grid shows 2026-W51, loaded: the rows the table has for it. */
function showWeek51() {
  const cells: Record<string, Cell> = {};
  for (const row of db.rows.values()) {
    if (row.week_id !== WEEK) continue;
    cells[row.id] = {
      id: row.id,
      trackId: row.track_id as string,
      weekId: WEEK,
      dayIndex: row.day_index as number,
      status: row.status as Cell["status"],
      items: (row.items as Item[] | null) ?? undefined,
    };
  }
  useGridStore.setState({ weekId: WEEK, cells, loading: false, loadError: null });
}

/** Deletes a task of Saturday as the app does: the day is stored without it, and then
 *  the task is handed to the trash. */
async function deleteTask(itemId: string) {
  const cell = useGridStore.getState().cells[UNI_SAT];
  const index = cell.items!.findIndex((item) => item.id === itemId);
  const task = cell.items![index];
  await useGridStore.getState().editTasks(cell, (items) => items.filter((item) => item.id !== itemId));
  taskDeleted(SAT, task, index);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  storage = fakeStorage();
  vi.stubGlobal("localStorage", storage);
  db.rows.clear();
  db.userId = "user-1";
  db.reads = 0;
  db.failWrites = 0;
  db.writes = [];
  resetTaskTrash();
  useTrackStore.setState({ tracks: [uni, guitar], status: "ready" });
  useGridStore.setState({ weekId: "2026-W40", cells: {}, savingCells: {}, loading: false, loadError: null });
  useToastStore.setState({ toasts: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a deleted task is kept for a while", () => {
  beforeEach(async () => {
    put(UNI_SAT, { status: "in-progress", items: [a, b, c] });
    showWeek51();
    await hydrateTaskTrash();
  });

  it("with the day it was in and its place in the list, on this device and for this account", async () => {
    await deleteTask("b");
    expect(itemIds(UNI_SAT)).toEqual(["a", "c"]);
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({ ...SAT, index: 1, item: b, deletedAt: NOW });
    expect(savedOnDevice()).toEqual([...entries()]);
    expect([...storage.data.keys()]).toEqual([KEY]);
  });

  it("says so with a toast that offers to undo it, longer than the usual one", async () => {
    await deleteTask("a");
    const [shown] = useToastStore.getState().toasts;
    expect(shown.kind).toBe("success");
    expect(shown.message).toBe("Borraste «Parcial física».");
    expect(shown.action?.label).toBe("Deshacer");
    expect(shown.duration).toBe(UNDO_MS);
    expect(UNDO_MS).toBeGreaterThan(4000);
  });

  it("«Deshacer» puts it back where it was, and it leaves the trash", async () => {
    await deleteTask("b");
    useToastStore.getState().toasts[0].action!.run();
    await tick();
    expect(itemIds(UNI_SAT)).toEqual(["a", "b", "c"]);
    expect((storedDay(UNI_SAT)?.items as Item[])[1]).toEqual(b);
    expect(shownIds(UNI_SAT)).toEqual(["a", "b", "c"]);
    expect(entries()).toEqual([]);
    expect(storage.data.has(KEY)).toBe(false);
    expect(toasts()).toContain("«Resumen» volvió a Universidad, el sábado 19 de diciembre.");
  });

  it("the day follows its list again: one that was done with what was left reopens", async () => {
    await useGridStore.getState().editTasks(useGridStore.getState().cells[UNI_SAT], () => [a, b]);
    await deleteTask("a");
    expect(storedDay(UNI_SAT)?.status).toBe("done");
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b"]);
    expect(storedDay(UNI_SAT)?.status).toBe("in-progress");
  });

  it("goes at the end of a list that is shorter now", async () => {
    await deleteTask("c");
    await useGridStore.getState().editTasks(useGridStore.getState().cells[UNI_SAT], () => [a]);
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "c"]);
  });

  it("is stored again, and never twice, in a day whose copy here already has it", async () => {
    await deleteTask("b");
    const writes = db.writes.length;
    await useGridStore.getState().editTasks(useGridStore.getState().cells[UNI_SAT], (items) => [...items, b]);
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "c", "b"]);
    expect(db.writes).toHaveLength(writes + 2);
    expect(entries()).toEqual([]);
  });

  it("goes back even if this copy of the day still shows it: it was deleted in another tab", async () => {
    // The other tab stored the day without it, and left it in the trash the two share.
    put(UNI_SAT, { status: "in-progress", items: [a, c] });
    trashTask(SAT, b, 1);
    expect(shownIds(UNI_SAT)).toEqual(["a", "b", "c"]);
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b", "c"]);
    expect(entries()).toEqual([]);
  });

  it("several can wait there, the last deleted first, and each goes back on its own", async () => {
    await deleteTask("a");
    vi.setSystemTime(NOW + 1000);
    await deleteTask("c");
    expect(entries().map((e) => e.item.id)).toEqual(["c", "a"]);
    expect(await restoreTrashed(entries()[1].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b"]);
    expect(entries().map((e) => e.item.id)).toEqual(["c"]);
    expect(savedOnDevice()).toEqual([...entries()]);
  });

  it("tells whoever keeps its own copy of the day, until it stops listening", async () => {
    const seen: unknown[] = [];
    const stop = onTaskRestored((task) => seen.push(task));
    await deleteTask("b");
    const back = restoreTrashed(entries()[0].id);
    // At once, before the day is stored: a list sent whole meanwhile has to carry it.
    expect(seen).toEqual([{ ...SAT, item: b, index: 1 }]);
    expect(itemIds(UNI_SAT)).toEqual(["a", "c"]);
    expect(await back).toBe(true);
    expect(seen).toHaveLength(1);
    stop();
    await deleteTask("b");
    await restoreTrashed(entries()[0].id);
    expect(seen).toHaveLength(1);
  });

  it("tells them too when it couldn't go back after all", async () => {
    const seen: unknown[] = [];
    onTaskRestored((task) => seen.push(task));
    await deleteTask("b");
    db.failWrites = 1;
    expect(await restoreTrashed(entries()[0].id)).toBe(false);
    expect(seen).toEqual([
      { ...SAT, item: b, index: 1 },
      { ...SAT, item: b, index: 1, undone: true },
    ]);
  });
});

describe("twelve hours, and no more", () => {
  beforeEach(async () => {
    put(UNI_SAT, { status: "in-progress", items: [a, b, c] });
    showWeek51();
    await hydrateTaskTrash();
    await deleteTask("a");
    useToastStore.setState({ toasts: [] });
  });

  it("a minute before, it still goes back", async () => {
    vi.setSystemTime(NOW + 12 * HOUR - 60_000);
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b", "c"]);
  });

  it("at twelve hours it can't be recovered: nothing is written and it leaves the device", async () => {
    const { id } = entries()[0];
    const writes = db.writes.length;
    vi.setSystemTime(NOW + 12 * HOUR);
    expect(await restoreTrashed(id)).toBe(false);
    expect(toasts()).toEqual([TOO_LATE_ERROR]);
    expect(db.writes).toHaveLength(writes);
    expect(itemIds(UNI_SAT)).toEqual(["b", "c"]);
    expect(entries()).toEqual([]);
    expect(storage.data.has(KEY)).toBe(false);
  });

  it("looking at the list again takes out the ones whose time is over", () => {
    vi.setSystemTime(NOW + 11 * HOUR);
    refreshTaskTrash();
    expect(entries()).toHaveLength(1);
    expect(useTaskTrash.getState().checkedAt).toBe(NOW + 11 * HOUR);
    vi.setSystemTime(NOW + 12 * HOUR + 1);
    refreshTaskTrash();
    expect(entries()).toEqual([]);
    expect(storage.data.has(KEY)).toBe(false);
  });

  it("opening the app the next day finds nothing to recover", async () => {
    resetTaskTrash();
    vi.setSystemTime(NOW + 20 * HOUR);
    await hydrateTaskTrash();
    expect(entries()).toEqual([]);
    // Nor does the device keep what the task said.
    expect(storage.data.size).toBe(0);
  });
});

describe("when it can't be put back", () => {
  beforeEach(async () => {
    put(UNI_SAT, { status: "in-progress", items: [a, b, c] });
    showWeek51();
    await hydrateTaskTrash();
    await deleteTask("b");
    useToastStore.setState({ toasts: [] });
  });

  it("a failed save says so and leaves it in the trash, to try again", async () => {
    const { id } = entries()[0];
    db.failWrites = 1;
    expect(await restoreTrashed(id)).toBe(false);
    expect(toasts()).toEqual([RESTORE_ERROR]);
    expect(itemIds(UNI_SAT)).toEqual(["a", "c"]);
    expect(shownIds(UNI_SAT)).toEqual(["a", "c"]);
    expect(entries().map((e) => e.id)).toEqual([id]);
    expect(useTaskTrash.getState().restoring).toEqual({});

    expect(await restoreTrashed(id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b", "c"]);
  });

  it("a track that no longer exists has no day to put it in", async () => {
    const writes = db.writes.length;
    useTrackStore.setState({ tracks: [guitar], status: "ready" });
    expect(await restoreTrashed(entries()[0].id)).toBe(false);
    expect(toasts()).toEqual([NO_TRACK_ERROR]);
    expect(db.writes).toHaveLength(writes);
    expect(entries()).toHaveLength(1);
  });

  it("tracks that haven't loaded yet are not taken for gone", async () => {
    useTrackStore.setState({ tracks: [], status: "loading" });
    expect(await restoreTrashed(entries()[0].id)).toBe(false);
    expect(toasts()).toEqual([RESTORE_ERROR]);
  });

  it("pressing twice puts it back once", async () => {
    const { id } = entries()[0];
    const writes = db.writes.length;
    const first = restoreTrashed(id);
    expect(useTaskTrash.getState().restoring).toEqual({ [id]: true });
    expect(await restoreTrashed(id)).toBe(false);
    expect(await first).toBe(true);
    expect(db.writes).toHaveLength(writes + 1);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b", "c"]);
    expect(toasts()).toEqual(["«Resumen» volvió a Universidad, el sábado 19 de diciembre."]);
  });
});

describe("days the grid isn't showing", () => {
  beforeEach(() => hydrateTaskTrash());

  it("a day of another week is read first, and the task goes into what it has now", async () => {
    put("uni_2026-W49_2", { status: "in-progress", items: [a, c] });
    const entry = trashTask({ trackId: "uni", weekId: "2026-W49", dayIndex: 2 }, b, 1);
    expect(await restoreTrashed(entry.id)).toBe(true);
    expect(db.reads).toBe(1);
    expect(itemIds("uni_2026-W49_2")).toEqual(["a", "b", "c"]);
    expect(toasts()).toEqual(["«Resumen» volvió a Universidad, el miércoles 2 de diciembre."]);
  });

  it("a day that has no row any more gets one", async () => {
    const entry = trashTask({ trackId: "uni", weekId: "2026-W49", dayIndex: 2 }, a, 3);
    expect(await restoreTrashed(entry.id)).toBe(true);
    expect(itemIds("uni_2026-W49_2")).toEqual(["a"]);
    expect(storedDay("uni_2026-W49_2")?.status).toBe("in-progress");
  });

  it("a track without checklists of its own keeps the tasks written in its days", async () => {
    put("guitar_2026-W51_5", { status: "done", items: [a] });
    showWeek51();
    const entry = trashTask({ trackId: "guitar", weekId: WEEK, dayIndex: 5 }, c, 0);
    expect(await restoreTrashed(entry.id)).toBe(true);
    expect(itemIds("guitar_2026-W51_5")).toEqual(["c", "a"]);
    // Its status is the session's, not the list's.
    expect(storedDay("guitar_2026-W51_5")?.status).toBe("done");
  });
});

describe("a task «en bucle»", () => {
  const rule = { id: "r1", text: "Repasar", days: [5], start: "2026-12-01", skips: ["2026-12-19"] };
  const given: Item = { id: instanceId("r1", "2026-12-19"), text: "Repasar", done: false };

  beforeEach(async () => {
    put(UNI_SAT, { status: "in-progress", items: [a] });
    showWeek51();
    await hydrateTaskTrash();
  });

  it("goes back as the one its rule gave that day, so the rule doesn't give another", async () => {
    useTrackStore.setState({ tracks: [track("uni", "Universidad", "task-based", { repeats: [rule] })], status: "ready" });
    const entry = trashTask(SAT, given, 1);
    expect(await restoreTrashed(entry.id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", given.id]);
  });

  it("goes back as a task of its own when its rule was stopped: nothing takes it out again", async () => {
    const entry = trashTask(SAT, given, 1);
    expect(await restoreTrashed(entry.id)).toBe(true);
    const [, back] = storedDay(UNI_SAT)?.items as Item[];
    expect(back).toMatchObject({ text: "Repasar", done: false });
    expect(back.id).not.toBe(given.id);
    expect(back.id.startsWith("rep-")).toBe(false);
  });

  it("the same when its rule no longer has that day of the week", async () => {
    const moved = { ...rule, days: [0, 2] };
    useTrackStore.setState({ tracks: [track("uni", "Universidad", "task-based", { repeats: [moved] })], status: "ready" });
    const entry = trashTask(SAT, given, 0);
    expect(await restoreTrashed(entry.id)).toBe(true);
    expect(itemIds(UNI_SAT)[0].startsWith("rep-")).toBe(false);
  });
});

describe("what the device keeps, and for whom", () => {
  it("what was deleted before the account was known is stored once it is", async () => {
    trashTask(SAT, a, 0);
    expect(entries()).toHaveLength(1);
    expect(storage.data.size).toBe(0);
    await tick();
    expect(useTaskTrash.getState().userId).toBe("user-1");
    expect(savedOnDevice()).toEqual([...entries()]);
  });

  it("reads what this account left on the device, without what has expired", async () => {
    const kept = { id: "e1", ...SAT, index: 0, item: a, deletedAt: NOW - HOUR };
    const expired = { id: "e2", ...SAT, index: 1, item: b, deletedAt: NOW - 13 * HOUR };
    storage.data.set(KEY, JSON.stringify([expired, kept]));
    await hydrateTaskTrash();
    expect(entries()).toEqual([kept]);
    expect(useTaskTrash.getState().checkedAt).toBe(NOW);
    // The expired one leaves the device too.
    expect(savedOnDevice()).toEqual([kept]);
  });

  it("never shows one account the tasks another one deleted", async () => {
    const theirs = { id: "e1", ...SAT, index: 0, item: a, deletedAt: NOW - HOUR };
    storage.data.set(`${TRASH_KEY}:user-2`, JSON.stringify([theirs]));
    await hydrateTaskTrash();
    expect(entries()).toEqual([]);
    trashTask(SAT, b, 0);
    expect(JSON.parse(storage.data.get(`${TRASH_KEY}:user-2`)!)).toEqual([theirs]);

    // The other account signs in on this device: it finds its own, and only its own.
    db.userId = "user-2";
    await hydrateTaskTrash();
    expect(entries()).toEqual([theirs]);
    expect((savedOnDevice() as unknown[]).length).toBe(1);
  });

  it("the expired tasks of another account leave the device too; its fresh ones stay", async () => {
    const fresh = { id: "e1", ...SAT, index: 0, item: a, deletedAt: NOW - HOUR };
    const expired = { id: "e2", ...SAT, index: 0, item: b, deletedAt: NOW - 13 * HOUR };
    storage.data.set(`${TRASH_KEY}:user-2`, JSON.stringify([fresh, expired]));
    storage.data.set(`${TRASH_KEY}:user-3`, JSON.stringify([expired]));
    storage.data.set("gridmind-import-prefs-v1", "{}");
    await hydrateTaskTrash();
    expect(entries()).toEqual([]);
    expect(JSON.parse(storage.data.get(`${TRASH_KEY}:user-2`)!)).toEqual([fresh]);
    expect(storage.data.has(`${TRASH_KEY}:user-3`)).toBe(false);
    // Nothing else of the app is touched.
    expect(storage.data.get("gridmind-import-prefs-v1")).toBe("{}");
  });

  it("opening the app takes the expired ones off the device, with nobody signed in too", () => {
    const fresh = { id: "e1", ...SAT, index: 0, item: a, deletedAt: NOW - HOUR };
    const expired = { id: "e2", ...SAT, index: 0, item: b, deletedAt: NOW - 13 * HOUR };
    storage.data.set(`${TRASH_KEY}:user-2`, JSON.stringify([fresh, expired]));
    storage.data.set(`${TRASH_KEY}:user-3`, JSON.stringify([expired]));
    sweepTaskTrash();
    expect(JSON.parse(storage.data.get(`${TRASH_KEY}:user-2`)!)).toEqual([fresh]);
    expect(storage.data.has(`${TRASH_KEY}:user-3`)).toBe(false);
    // Nobody's list is read for it.
    expect(entries()).toEqual([]);
    expect(useTaskTrash.getState().userId).toBeNull();
  });

  it("signing out forgets the list on screen, not the one on the device", async () => {
    await hydrateTaskTrash();
    trashTask(SAT, a, 0);
    const saved = savedOnDevice();
    forgetTaskTrash();
    expect(entries()).toEqual([]);
    expect(useTaskTrash.getState().userId).toBeNull();
    expect(savedOnDevice()).toEqual(saved);
    // Back in with the same account: it is there again.
    await hydrateTaskTrash();
    expect(entries()).toEqual(saved);
  });

  it("with nobody signed in, the list stays in memory and nothing is stored", async () => {
    db.userId = null;
    await hydrateTaskTrash();
    trashTask(SAT, a, 0);
    await tick();
    expect(entries()).toHaveLength(1);
    expect(storage.data.size).toBe(0);
  });

  it("takes what is stored for nothing when it can't be read", async () => {
    storage.data.set(KEY, "{not json");
    await hydrateTaskTrash();
    expect(entries()).toEqual([]);
    expect(storage.data.has(KEY)).toBe(false);
    storage.data.set(KEY, JSON.stringify({ entries: "x" }));
    resetTaskTrash();
    await hydrateTaskTrash();
    expect(entries()).toEqual([]);
  });

  it("takes in what another tab of the browser deleted", async () => {
    await hydrateTaskTrash();
    const fromOtherTab = { id: "e9", ...SAT, index: 0, item: c, deletedAt: NOW - 1000 };
    storage.data.set(KEY, JSON.stringify([fromOtherTab]));
    refreshTaskTrash();
    expect(entries()).toEqual([fromOtherTab]);
    // And adds to it, instead of writing its own list over it.
    trashTask(SAT, a, 0);
    expect((savedOnDevice() as { id: string }[]).map((e) => e.id)).toEqual([entries()[0].id, "e9"]);
  });

  it("still works on a device that refuses to store anything", async () => {
    put(UNI_SAT, { status: "in-progress", items: [a, b] });
    showWeek51();
    storage.refuse = true;
    await hydrateTaskTrash();
    await deleteTask("a");
    expect(entries()).toHaveLength(1);
    expect(storage.data.size).toBe(0);
    expect(await restoreTrashed(entries()[0].id)).toBe(true);
    expect(itemIds(UNI_SAT)).toEqual(["a", "b"]);
    expect(entries()).toEqual([]);
  });

  it("works too where there is no storage at all", async () => {
    vi.stubGlobal("localStorage", undefined);
    await hydrateTaskTrash();
    trashTask(SAT, a, 0);
    expect(entries()).toHaveLength(1);
  });
});
