import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, RepeatRule, Track } from "@/app/lib/types";

// The real grid store and the real queries of the cells run against this fake Supabase client:
// a table of cells, and save_cell_items as in
// supabase/migrations/20261221_04_cells_atomic_writes.sql. The tracks are saved through a mock
// of their queries, and the trash only says what it was handed.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  /** How many of the next writes fail without being stored. */
  failWrites: 0,
  /** The writes that reached the server, in order. */
  writes: [] as Record<string, unknown>[],
}));
const taskDeleted = vi.hoisted(() => vi.fn());

vi.mock("@/app/lib/supabase", () => {
  const select = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      in: (column: string, values: unknown[]) => (filters.push((r) => values.includes(r[column])), query),
      then: (resolve: (answer: unknown) => void) =>
        resolve({ data: [...db.rows.values()].filter((r) => filters.every((f) => f(r))), error: null }),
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
      auth: { getSession: async () => ({ data: { session: { user: { id: "user-1" } } }, error: null }) },
      from: () => ({ select }),
      rpc: (_name: string, args: Record<string, unknown>) => saveCellItems(args),
    },
  };
});
vi.mock("@/app/db/queries/tracks", () => ({
  getActiveTracks: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(async () => {}),
  archiveTrack: vi.fn(),
  seedDefaultTracks: vi.fn(),
  reorderTracks: vi.fn(),
}));
vi.mock("@/app/features/task-trash/trashStore", () => ({ taskDeleted }));

const { useGridStore, cellsSettled } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");
const { useToastStore } = await import("@/app/store/toastStore");
const { instanceId, projectCells } = await import("@/app/lib/repeats");
const { addDayTask, editShownDay, removeDayTask, toggleDayTask, trackDays } = await import(
  "@/app/features/calendar/dayEdits"
);

// Saturday 2026-12-19, 11:00 in Bogotá: day 5 of 2026-W51. The grid shows that week.
const NOW = Date.parse("2026-12-19T16:00:00Z");
const TODAY = "2026-12-19";
const W51 = "2026-W51";
const W52 = "2026-W52";
const SAT = "uni_2026-W51_5";
/** Tuesday of next week: a day to come, of a week the grid isn't showing. */
const TUE = "2026-12-22";
const NEXT_TUE = "uni_2026-W52_1";

const a: Item = { id: "a", text: "Parcial física", done: false };
const b: Item = { id: "b", text: "Resumen", done: true, completedAt: 5 };
const c: Item = { id: "c", text: "Ejercicios", done: false };
const rule: RepeatRule = { id: "r1", text: "Repasar apuntes", days: [0, 1, 2, 3, 4], start: "2026-12-01" };
/** The task the rule gives next Tuesday. */
const given: Item = { id: instanceId("r1", TUE), text: "Repasar apuntes", done: false };

const track = (id: string, kind: "task-based" | "session-based", repeats?: RepeatRule[]): Track => ({
  id,
  name: id,
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind, reflectionLevel: "none", reflectionFields: {}, ...(repeats ? { repeats } : {}) },
});
const uni = track("uni", "task-based");
const guitar = track("guitar", "session-based");
const uniWithRule = track("uni", "task-based", [rule]);

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
/** The cells of a week as a read of the table gives them. */
function read(weekId: string): Record<string, Cell> {
  const cells: Record<string, Cell> = {};
  for (const row of db.rows.values()) {
    if (row.week_id !== weekId) continue;
    cells[row.id] = {
      id: row.id,
      trackId: row.track_id as string,
      weekId,
      dayIndex: row.day_index as number,
      status: row.status as Cell["status"],
      items: (row.items as Item[] | null) ?? undefined,
    };
  }
  return cells;
}
/** The grid shows 2026-W51, loaded. */
const showWeek51 = () => useGridStore.setState({ weekId: W51, cells: read(W51), loading: false, loadError: null });
/** What the calendar shows of a week: what it read, with the tasks "en bucle" of the days to come. */
const calendar = (weekId: string) => projectCells(read(weekId), useTrackStore.getState().tracks, [weekId], TODAY);
/** A track's day as the calendar shows it. */
const dayOf = (cells: Readonly<Record<string, Cell>>, dateKey: string, trackId = "uni") =>
  trackDays(useTrackStore.getState().tracks, cells, dateKey).find((day) => day.track.id === trackId)!;

const storedItems = (id: string) => (db.rows.get(id)?.items as Item[] | null) ?? [];
const storedIds = (id: string) => storedItems(id).map((item) => item.id);
const shownIds = (id: string) => (useGridStore.getState().cells[id]?.items ?? []).map((item) => item.id);
const rulesOf = () => useTrackStore.getState().tracks.find((t) => t.id === "uni")?.config.repeats ?? [];
const toasts = () => useToastStore.getState().toasts.flatMap((t) => [t.message, ...t.grouped]);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.rows.clear();
  db.failWrites = 0;
  db.writes = [];
  taskDeleted.mockReset();
  useTrackStore.setState({ tracks: [uni, guitar], status: "ready" });
  useGridStore.setState({ weekId: W51, cells: {}, savingCells: {}, loading: false, loadError: null });
  useToastStore.setState({ toasts: [] });
});
afterEach(async () => {
  await cellsSettled();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("trackDays: what the window shows of a day", () => {
  it("each track, in their order, with its cell of that day and its tasks", () => {
    put(SAT, { status: "in-progress", items: [a, b] });
    put("guitar_2026-W51_5", { status: "done" });
    put("uni_2026-W51_4", { status: "done", items: [c] });
    const cells = read(W51);
    expect(trackDays([uni, guitar], cells, TODAY)).toEqual([
      { track: uni, cell: cells[SAT], tasks: [a, b] },
      { track: guitar, cell: cells["guitar_2026-W51_5"], tasks: [] },
    ]);
  });

  it("a track without a row that day has an empty day, ready to be given its first task", () => {
    expect(trackDays([uni], {}, TUE)).toEqual([
      { track: uni, cell: { id: NEXT_TUE, trackId: "uni", weekId: W52, dayIndex: 1, status: "empty" }, tasks: [] },
    ]);
  });
});

describe("a change made from the calendar goes to the newest list of its day", () => {
  it("checking a task leaves what the day got since the window drew it", async () => {
    put(SAT, { status: "in-progress", items: [a, b] });
    const drawn = dayOf(read(W51), TODAY);
    // Meanwhile the day gets a task somewhere else: the panel, the trash putting one back.
    put(SAT, { status: "in-progress", items: [a, b, c] });
    showWeek51();

    await toggleDayTask(drawn, "a");
    expect(storedItems(SAT)).toEqual([{ ...a, done: true, completedAt: NOW }, b, c]);
    expect(shownIds(SAT)).toEqual(["a", "b", "c"]);
  });

  it("unchecking it takes its time of completion away", async () => {
    put(SAT, { status: "done", items: [b] });
    showWeek51();
    await toggleDayTask(dayOf(read(W51), TODAY), "b");
    expect(storedItems(SAT)).toEqual([{ id: "b", text: "Resumen", done: false }]);
    expect(db.rows.get(SAT)?.status).toBe("in-progress");
  });

  it("a new task goes after the ones the day has now, and shows at once", async () => {
    put(SAT, { status: "in-progress", items: [a] });
    const drawn = dayOf(read(W51), TODAY);
    put(SAT, { status: "in-progress", items: [a, c] });
    showWeek51();

    const saving = addDayTask(drawn, "Leer cap. 5");
    // Before it is stored.
    expect((useGridStore.getState().cells[SAT].items ?? []).map((item) => item.text)).toEqual([
      "Parcial física",
      "Ejercicios",
      "Leer cap. 5",
    ]);
    await saving;
    expect(storedItems(SAT).map((item) => item.text)).toEqual(["Parcial física", "Ejercicios", "Leer cap. 5"]);
  });

  it("what a task keeps meanwhile is not lost: the list isn't sent as the window had it", async () => {
    put(SAT, { status: "in-progress", items: [a, c] });
    showWeek51();
    const drawn = dayOf(read(W51), TODAY);
    // "Empezar con IA" keeps something in a task, through the store, after the window drew the day.
    await useGridStore
      .getState()
      .editTasks(drawn.cell, (items) => items.map((item) => (item.id === "a" ? { ...item, ai: { minutes: 15 } } : item)));

    await toggleDayTask(drawn, "c");
    expect(storedItems(SAT)).toEqual([
      { ...a, ai: { minutes: 15 } },
      { ...c, done: true, completedAt: NOW },
    ]);
  });

  it("a day of a week the grid isn't showing starts from the cell the calendar has", async () => {
    put(NEXT_TUE, { status: "in-progress", items: [a] });
    const saving = addDayTask(dayOf(calendar(W52), TUE), "Leer cap. 5");
    // At once, though the store had never held that day: the calendar follows the store.
    expect(shownIds(NEXT_TUE)).toHaveLength(2);
    await saving;
    expect(storedItems(NEXT_TUE).map((item) => item.text)).toEqual(["Parcial física", "Leer cap. 5"]);
    expect(db.writes).toHaveLength(1);
  });

  it("a day without a row gets one", async () => {
    await addDayTask(dayOf(calendar(W52), TUE), "Leer cap. 5");
    expect(db.rows.get(NEXT_TUE)).toMatchObject({ track_id: "uni", week_id: W52, day_index: 1, status: "in-progress" });
    expect(storedItems(NEXT_TUE).map((item) => item.text)).toEqual(["Leer cap. 5"]);
  });

  it("a change that can't be stored is undone, and whoever asked is told", async () => {
    put(SAT, { status: "in-progress", items: [a] });
    showWeek51();
    db.failWrites = 1;
    await expect(toggleDayTask(dayOf(read(W51), TODAY), "a")).rejects.toThrow("offline");
    expect(useGridStore.getState().cells[SAT].items).toEqual([a]);
    expect(storedItems(SAT)).toEqual([a]);
  });
});

describe("deleting a task from the calendar", () => {
  it("takes it out of its day and hands it to the trash, with the place it had", async () => {
    put(SAT, { status: "in-progress", items: [a, b, c] });
    showWeek51();
    const day = dayOf(read(W51), TODAY);
    expect(await removeDayTask(day, "b")).toBe(true);
    expect(storedIds(SAT)).toEqual(["a", "c"]);
    expect(taskDeleted.mock.calls).toEqual([[day.cell, b, 1]]);
  });

  it("the trash gets it as it was in the newest list, not as the window drew it", async () => {
    put(SAT, { status: "in-progress", items: [a, c] });
    const drawn = dayOf(read(W51), TODAY);
    const kept = { ...c, ai: { minutes: 15 } };
    put(SAT, { status: "in-progress", items: [a, b, kept] });
    showWeek51();
    expect(await removeDayTask(drawn, "c")).toBe(true);
    expect(taskDeleted.mock.calls).toEqual([[drawn.cell, kept, 2]]);
  });

  it("one that has files stays, and says why", async () => {
    const file = {
      id: "f1",
      name: "apuntes.pdf",
      size: 2048,
      type: "application/pdf",
      key: "u/6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f/c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e01/apuntes.pdf",
      at: 1,
    };
    put(SAT, { status: "in-progress", items: [{ ...a, files: [file] }, c] });
    showWeek51();
    expect(await removeDayTask(dayOf(read(W51), TODAY), "a")).toBe(false);
    expect(storedIds(SAT)).toEqual(["a", "c"]);
    expect(db.writes).toHaveLength(0);
    expect(taskDeleted).not.toHaveBeenCalled();
    expect(toasts().join(" ")).toMatch(/tiene 1 archivo/);
  });

  it("one that is no longer in its day isn't handed to the trash", async () => {
    put(SAT, { status: "in-progress", items: [a, c] });
    const drawn = dayOf(read(W51), TODAY);
    put(SAT, { status: "in-progress", items: [a] });
    showWeek51();
    expect(await removeDayTask(drawn, "c")).toBe(false);
    expect(taskDeleted).not.toHaveBeenCalled();
    expect(storedIds(SAT)).toEqual(["a"]);
  });

  it("nothing goes to the trash when the day couldn't be stored", async () => {
    put(SAT, { status: "in-progress", items: [a, c] });
    showWeek51();
    db.failWrites = 1;
    await expect(removeDayTask(dayOf(read(W51), TODAY), "c")).rejects.toThrow("offline");
    expect(taskDeleted).not.toHaveBeenCalled();
    expect(shownIds(SAT)).toEqual(["a", "c"]);
  });
});

describe("a day to come, which shows its tasks «en bucle» before they are stored", () => {
  beforeEach(() => useTrackStore.setState({ tracks: [uniWithRule, guitar], status: "ready" }));

  it("its first change stores it as the calendar shows it", async () => {
    const day = dayOf(calendar(W52), TUE);
    expect(day.tasks).toEqual([given]);
    await toggleDayTask(day, given.id);
    expect(storedItems(NEXT_TUE)).toEqual([{ ...given, done: true, completedAt: NOW }]);
    expect(db.writes).toHaveLength(1);
  });

  it("also when the store holds that day without them: a task was moved or scanned there", async () => {
    // The day as a move leaves it in the store: stored, and never planned.
    put(NEXT_TUE, { status: "in-progress", items: [c] });
    useGridStore.setState({ cells: read(W52) });
    const day = dayOf(calendar(W52), TUE);
    expect(day.tasks).toEqual([c, given]);

    await toggleDayTask(day, given.id);
    expect(storedItems(NEXT_TUE)).toEqual([c, { ...given, done: true, completedAt: NOW }]);
    expect(shownIds(NEXT_TUE)).toEqual(["c", given.id]);
  });

  it("erasing one of them tells its rule to leave that day out, there too", async () => {
    put(NEXT_TUE, { status: "in-progress", items: [c] });
    useGridStore.setState({ cells: read(W52) });
    const day = dayOf(calendar(W52), TUE);

    expect(await removeDayTask(day, given.id)).toBe(true);
    expect(storedIds(NEXT_TUE)).toEqual(["c"]);
    expect(rulesOf()[0].skips).toEqual([TUE]);
    expect(taskDeleted.mock.calls).toEqual([[day.cell, given, 1]]);
    // So the calendar doesn't give it back.
    expect(dayOf(calendar(W52), TUE).tasks).toEqual([c]);
  });

  it("erasing it from a day the store doesn't hold tells its rule the same", async () => {
    const day = dayOf(calendar(W52), TUE);
    expect(await removeDayTask(day, given.id)).toBe(true);
    expect(rulesOf()[0].skips).toEqual([TUE]);
    expect(storedIds(NEXT_TUE)).toEqual([]);
  });

  it("if neither the day as shown nor the change can be stored, it is told once and undone", async () => {
    put(NEXT_TUE, { status: "in-progress", items: [c] });
    useGridStore.setState({ cells: read(W52) });
    db.failWrites = 2;
    await expect(toggleDayTask(dayOf(calendar(W52), TUE), given.id)).rejects.toThrow("offline");
    await cellsSettled();
    expect(storedItems(NEXT_TUE)).toEqual([c]);
    expect(shownIds(NEXT_TUE)).toEqual(["c"]);
  });

  it("a day that has arrived is changed as it is: its tasks «en bucle» are stored elsewhere", async () => {
    put(SAT, { status: "in-progress", items: [a] });
    showWeek51();
    await toggleDayTask(dayOf(calendar(W51), TODAY), "a");
    expect(storedIds(SAT)).toEqual(["a"]);
    expect(db.writes).toHaveLength(1);
  });

  it("a day that is already as it shows is written once", async () => {
    put(NEXT_TUE, { status: "in-progress", items: [c, given] });
    useGridStore.setState({ cells: read(W52) });
    await editShownDay(uniWithRule, calendar(W52)[NEXT_TUE], (items) => items.filter((item) => item.id !== "c"));
    expect(storedIds(NEXT_TUE)).toEqual([given.id]);
    expect(db.writes).toHaveLength(1);
  });
});
