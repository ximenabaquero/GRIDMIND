import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, RepeatRule, Track } from "@/app/lib/types";

// The real stores and the real queries of the cells run against this fake Supabase client:
// a table of cells, and save_cell_items as in
// supabase/migrations/20261221_04_cells_atomic_writes.sql. The tracks are saved through a
// mock of their queries.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  reads: 0,
  failReads: false,
  failWrites: false,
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
    if (db.failWrites) return { data: null, error: new Error("offline") };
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
  updateTrack: vi.fn(),
  archiveTrack: vi.fn(),
  seedDefaultTracks: vi.fn(),
  reorderTracks: vi.fn(),
}));

const { useGridStore, cellsSettled } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");
const { useToastStore } = await import("@/app/store/toastStore");
const { projectDisplayedWeek, startRepeatSync, storeArrivedDays } = await import("@/app/store/repeatSync");
const { instanceId } = await import("@/app/lib/repeats");
const { startRepeat, stopRepeat, changeRepeat, REPEAT_SAVE_ERROR } = await import("@/app/features/tasks/repeatActions");
const trackQueries = await import("@/app/db/queries/tracks");

// Today is Tuesday 22 December 2026: day 1 of 2026-W52.
const W51 = "2026-W51";
const W52 = "2026-W52";
const W53 = "2026-W53";
const MON = "2026-12-21";
const TUE = "2026-12-22";
const WED = "2026-12-23";
const NEXT_MON = "2026-12-28";
const cellId = (dayIndex: number, weekId = W52, trackId = "uni") => `${trackId}_${weekId}_${dayIndex}`;

const rule = (over: Partial<RepeatRule> = {}): RepeatRule => ({
  id: "r1",
  text: "Repasar apuntes",
  days: [0, 1, 2, 3, 4],
  start: MON,
  ...over,
});
const given = (dateKey: string, over: Partial<Item> = {}, ruleId = "r1"): Item => ({
  id: instanceId(ruleId, dateKey),
  text: "Repasar apuntes",
  done: false,
  ...over,
});
const own: Item = { id: "own", text: "Leer cap. 5", done: false };

const track = (id: string, repeats?: RepeatRule[], kind = "task-based"): Track =>
  ({
    id,
    name: id,
    color: "#8B5CF6",
    icon: "📚",
    weeklyTarget: 5,
    createdAt: 0,
    order: 0,
    config: { kind, reflectionLevel: "none", reflectionFields: {}, ...(repeats ? { repeats } : {}) },
  }) as Track;

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
const stored = (id: string) => db.rows.get(id);
const storedIds = (id: string) => ((stored(id)?.items as Item[] | null) ?? []).map((i) => i.id);
const shownIds = (id: string) => (useGridStore.getState().cells[id]?.items ?? []).map((i) => i.id);
const writtenCells = () => db.writes.map((w) => w.p_id);
const rulesOf = (trackId = "uni") => useTrackStore.getState().tracks.find((t) => t.id === trackId)?.config.repeats ?? [];
const toasts = () => useToastStore.getState().toasts.flatMap((t) => [t.message, ...t.grouped]);
const setTracks = (...tracks: Track[]) => useTrackStore.setState({ tracks, status: "ready", loaded: true });

/** The grid shows a week, loaded: the rows the table has for it. */
function showWeek(weekId: string) {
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
  useGridStore.setState({ weekId, cells, loading: false, loadedWeekId: weekId, loadError: null });
}

/** Everything on its way has arrived. */
async function settled() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await cellsSettled();
  }
}

describe("tasks en bucle", () => {
  let stop: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 22, 11, 0, 0));
    db.rows.clear();
    db.reads = 0;
    db.failReads = false;
    db.failWrites = false;
    db.writes = [];
    vi.mocked(trackQueries.updateTrack).mockReset().mockResolvedValue(undefined);
    setTracks(track("uni", [rule()]), track("guitar", [rule()], "session-based"));
    useGridStore.setState({ weekId: "2026-W40", cells: {}, savingCells: {}, loading: false, loadedWeekId: null, loadError: null });
    useToastStore.setState({ toasts: [] });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    stop?.();
    stop = null;
    await settled();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("storeArrivedDays", () => {
    it("stores the task of today and of the earlier days of this week, not of the days to come", async () => {
      showWeek(W52);
      await storeArrivedDays();

      expect(writtenCells().sort()).toEqual([cellId(0), cellId(1)]);
      expect(stored(cellId(0))?.items).toEqual([given(MON)]);
      expect(stored(cellId(1))).toMatchObject({ items: [given(TUE)], status: "in-progress" });
      expect(stored(cellId(2))).toBeUndefined();
      expect(shownIds(cellId(1))).toEqual([given(TUE).id]);
      // The session track has rules in its config, and no checklist: it gets nothing.
      expect([...db.rows.keys()].some((id) => id.startsWith("guitar"))).toBe(false);
    });

    it("adds to what the day has, and reopens a day that was complete", async () => {
      const done = { ...own, done: true, completedAt: 5 };
      put(cellId(1), { status: "done", completed_at: 5, items: [done] });
      showWeek(W52);
      await storeArrivedDays();
      expect(stored(cellId(1))).toMatchObject({ items: [done, given(TUE)], status: "in-progress" });
    });

    it("stores nothing more the second time", async () => {
      showWeek(W52);
      await storeArrivedDays();
      const writes = db.writes.length;
      await storeArrivedDays();
      await Promise.all([storeArrivedDays(), storeArrivedDays()]);
      expect(db.writes).toHaveLength(writes);
      expect(storedIds(cellId(1))).toEqual([given(TUE).id]);
    });

    it("stores each task once when it is asked twice at the same time", async () => {
      showWeek(W52);
      await Promise.all([storeArrivedDays(), storeArrivedDays()]);
      expect(writtenCells().sort()).toEqual([cellId(0), cellId(1)]);
      expect(storedIds(cellId(1))).toEqual([given(TUE).id]);
    });

    it("reads this week when the grid shows another one, and keeps what its days have", async () => {
      put(cellId(1), { status: "in-progress", items: [own] });
      put(cellId(0, W53), { status: "in-progress", items: [own] });
      showWeek(W53);
      await storeArrivedDays();

      expect(db.reads).toBe(1);
      expect(storedIds(cellId(1))).toEqual(["own", given(TUE).id]);
      expect(storedIds(cellId(0))).toEqual([given(MON).id]);
      // The week on screen is another one: nothing of it is stored.
      expect(storedIds(cellId(0, W53))).toEqual(["own"]);
    });

    it("doesn't take a week the grid never loaded for an empty one", async () => {
      // As the store starts: this week, no cells, and nothing loaded yet.
      put(cellId(1), { status: "in-progress", items: [own] });
      useGridStore.setState({ weekId: W52, cells: {}, loading: false, loadedWeekId: null });
      await storeArrivedDays();
      expect(storedIds(cellId(1))).toEqual(["own", given(TUE).id]);
    });

    it("waits for the grid when this week is on its way to it", async () => {
      useGridStore.setState({ weekId: W52, cells: {}, loading: true, loadedWeekId: null });
      await storeArrivedDays();
      expect(db.reads).toBe(0);
      expect(db.writes).toHaveLength(0);
    });

    it("reads nothing when no track has rules, unless a rule has just changed", async () => {
      put(cellId(1), { status: "in-progress", items: [own, given(TUE)] });
      setTracks(track("uni"));
      showWeek(W53);
      await storeArrivedDays();
      expect(db.reads).toBe(0);
      // The last rule was stopped: today's task of it goes.
      await storeArrivedDays(true);
      // This week, and the one on screen as it is stored: its days to come follow the rules too.
      expect(db.reads).toBe(2);
      expect(storedIds(cellId(1))).toEqual(["own"]);
    });

    it("answers false when a day couldn't be stored, and stores it the next time", async () => {
      showWeek(W52);
      db.failWrites = true;
      expect(await storeArrivedDays()).toBe(false);
      expect(stored(cellId(1))).toBeUndefined();
      db.failWrites = false;
      expect(await storeArrivedDays()).toBe(true);
      expect(storedIds(cellId(1))).toEqual([given(TUE).id]);
    });

    it("rejects when this week can't be read, and writes nothing", async () => {
      showWeek(W53);
      db.failReads = true;
      await expect(storeArrivedDays()).rejects.toThrow("offline");
      expect(db.writes).toHaveLength(0);
    });

    it("does nothing until the tracks are known", async () => {
      useTrackStore.setState({ status: "loading" });
      showWeek(W52);
      await storeArrivedDays();
      expect(db.writes).toHaveLength(0);
    });

    it("leaves the weeks that have passed without the tasks they missed", async () => {
      setTracks(track("uni", [rule({ start: "2026-12-01" })]));
      showWeek(W52);
      await storeArrivedDays();
      expect([...db.rows.keys()].filter((id) => id.includes(W51))).toEqual([]);
    });
  });

  describe("projectDisplayedWeek", () => {
    it("shows the days to come of this week without storing them", () => {
      showWeek(W52);
      projectDisplayedWeek();
      expect(shownIds(cellId(2))).toEqual([given(WED).id]);
      expect(useGridStore.getState().cells[cellId(2)].status).toBe("in-progress");
      expect(shownIds(cellId(4))).toEqual([given("2026-12-25").id]);
      expect(shownIds(cellId(1))).toEqual([]);
      expect(shownIds(cellId(5))).toEqual([]);
      expect(db.writes).toHaveLength(0);
    });

    it("shows every day of a week to come", () => {
      showWeek(W53);
      projectDisplayedWeek();
      expect(shownIds(cellId(0, W53))).toEqual([given(NEXT_MON).id]);
      expect(db.writes).toHaveLength(0);
    });

    it("shows nothing in a week that has passed, nor in one that hasn't loaded", () => {
      showWeek(W51);
      projectDisplayedWeek();
      expect(useGridStore.getState().cells).toEqual({});
      useGridStore.setState({ weekId: W53, loadedWeekId: null });
      projectDisplayedWeek();
      expect(useGridStore.getState().cells).toEqual({});
    });

    it("doesn't touch the store when the week is already as planned", () => {
      showWeek(W53);
      projectDisplayedWeek();
      const cells = useGridStore.getState().cells;
      projectDisplayedWeek();
      expect(useGridStore.getState().cells).toBe(cells);
    });

    it("stores a day to come with the first change the user makes to it, whole", async () => {
      showWeek(W53);
      projectDisplayedWeek();
      const monday = useGridStore.getState().cells[cellId(0, W53)];
      await useGridStore.getState().editTasks(monday, (items) => [...items, own]);
      expect(storedIds(cellId(0, W53))).toEqual([given(NEXT_MON).id, "own"]);
      expect(writtenCells()).toEqual([cellId(0, W53)]);
    });
  });

  describe("a task the user takes away", () => {
    it("is not given to that day again", async () => {
      showWeek(W52);
      await storeArrivedDays();
      await useGridStore.getState().saveTasks("uni", 1, []);
      expect(rulesOf()[0].skips).toEqual([TUE]);
      expect(trackQueries.updateTrack).toHaveBeenCalledWith("uni", { config: useTrackStore.getState().tracks[0].config });

      await storeArrivedDays();
      projectDisplayedWeek();
      expect(storedIds(cellId(1))).toEqual([]);
      // The other days keep theirs.
      expect(storedIds(cellId(0))).toEqual([given(MON).id]);
      expect(shownIds(cellId(2))).toEqual([given(WED).id]);
    });

    it("is not shown again in a day to come either", async () => {
      showWeek(W53);
      projectDisplayedWeek();
      await useGridStore.getState().saveTasks("uni", 0, []);
      expect(rulesOf()[0].skips).toEqual([NEXT_MON]);
      projectDisplayedWeek();
      expect(shownIds(cellId(0, W53))).toEqual([]);
      expect(shownIds(cellId(1, W53))).toHaveLength(1);
    });

    it("isn't taken away by a save that started from the stored day, which never had it (the scanner)", async () => {
      showWeek(W52);
      stop = startRepeatSync();
      await settled();
      // Wednesday is to come: its task is on screen, and not stored.
      expect(shownIds(cellId(2))).toEqual([given(WED).id]);
      expect(stored(cellId(2))).toBeUndefined();

      const scanned: Item = { id: "scan-1", text: "Entregar taller", done: false };
      await useGridStore.getState().saveTasksForWeek("uni", W52, 2, [scanned], undefined, []);
      await settled();
      expect(rulesOf()[0].skips).toBeUndefined();
      expect(trackQueries.updateTrack).not.toHaveBeenCalled();
      // The task is still that day's: shown now, stored when the day arrives.
      expect(shownIds(cellId(2))).toEqual(["scan-1", given(WED).id]);
    });

    it("is known when the day is saved from the list a modal was given (the calendar)", async () => {
      // The grid shows another week: the store doesn't have that day.
      showWeek(W51);
      await useGridStore.getState().saveTasksForWeek("uni", W53, 0, [own], "in-progress", [given(NEXT_MON), own]);
      expect(rulesOf()[0].skips).toEqual([NEXT_MON]);
      expect(storedIds(cellId(0, W53))).toEqual(["own"]);
    });

    it("moved to another day, leaves its own for good and stays where it was taken", async () => {
      showWeek(W52);
      await storeArrivedDays();
      projectDisplayedWeek();
      expect(await useGridStore.getState().moveTask("uni", TUE, WED, given(TUE).id)).toBe(true);

      expect(rulesOf()[0].skips).toEqual([TUE]);
      await storeArrivedDays();
      projectDisplayedWeek();
      expect(storedIds(cellId(1))).toEqual([]);
      // Wednesday has its own and the one from Tuesday.
      expect(storedIds(cellId(2))).toEqual([given(WED).id, given(TUE).id]);
    });

    it("checking or renaming one is not taking it away", async () => {
      showWeek(W52);
      await storeArrivedDays();
      const today = useGridStore.getState().cells[cellId(1)];
      await useGridStore.getState().editTasks(today, (items) => items.map((i) => ({ ...i, done: true, text: "Repasar tema 3" })));
      expect(rulesOf()[0].skips).toBeUndefined();
      expect(trackQueries.updateTrack).not.toHaveBeenCalled();
    });

    it("says so when the rule couldn't be told", async () => {
      vi.mocked(trackQueries.updateTrack).mockRejectedValueOnce(new Error("offline"));
      showWeek(W52);
      await storeArrivedDays();
      await useGridStore.getState().saveTasks("uni", 1, []);
      await settled();
      expect(toasts().join(" ")).toContain("tarea en bucle");
    });
  });

  describe("while the app is open", () => {
    it("plans a week when it loads", async () => {
      useGridStore.setState({ weekId: W52, cells: {}, loading: true, loadedWeekId: null });
      stop = startRepeatSync();
      await settled();
      expect(db.writes).toHaveLength(0);

      showWeek(W52);
      await settled();
      expect(storedIds(cellId(1))).toEqual([given(TUE).id]);
      expect(shownIds(cellId(2))).toEqual([given(WED).id]);
      expect(stored(cellId(2))).toBeUndefined();
    });

    it("plans the week on screen when the tracks arrive after it", async () => {
      useTrackStore.setState({ tracks: [], status: "loading", loaded: false });
      showWeek(W52);
      stop = startRepeatSync();
      await settled();
      expect(db.writes).toHaveLength(0);

      setTracks(track("uni", [rule()]));
      await settled();
      expect(storedIds(cellId(0))).toEqual([given(MON).id]);
      expect(shownIds(cellId(3))).toHaveLength(1);
    });

    it("a new rule starts today: today and the days to come get it, the days that passed don't", async () => {
      setTracks(track("uni"));
      showWeek(W52);
      stop = startRepeatSync();
      expect(await startRepeat(useTrackStore.getState().tracks[0], { text: " Repasar apuntes ", days: [0, 1, 2] })).toBe(true);
      await settled();

      const [made] = rulesOf();
      expect(made).toMatchObject({ text: "Repasar apuntes", days: [0, 1, 2], start: TUE });
      expect(storedIds(cellId(0))).toEqual([]);
      expect(storedIds(cellId(1))).toEqual([instanceId(made.id, TUE)]);
      expect(shownIds(cellId(2))).toEqual([instanceId(made.id, WED)]);
      expect(shownIds(cellId(3))).toEqual([]);
    });

    it("made from a task, the rule leaves that task as the one of its day", async () => {
      setTracks(track("uni"));
      put(cellId(1), { status: "in-progress", items: [own] });
      showWeek(W52);
      stop = startRepeatSync();
      await startRepeat(useTrackStore.getState().tracks[0], { text: own.text, days: [1, 3] }, { weekId: W52, dayIndex: 1 });
      await settled();

      const [made] = rulesOf();
      expect(made.skips).toEqual([TUE]);
      expect(storedIds(cellId(1))).toEqual(["own"]);
      expect(shownIds(cellId(3))).toEqual([instanceId(made.id, "2026-12-24")]);
    });

    it("made from a task of a day to come, the rule starts that day", async () => {
      setTracks(track("uni"));
      showWeek(W53);
      stop = startRepeatSync();
      await startRepeat(useTrackStore.getState().tracks[0], { text: own.text, days: [0, 2] }, { weekId: W53, dayIndex: 0 });
      await settled();

      const [made] = rulesOf();
      expect(made).toMatchObject({ start: NEXT_MON, skips: [NEXT_MON] });
      expect(shownIds(cellId(0, W53))).toEqual([]);
      expect(shownIds(cellId(2, W53))).toEqual([instanceId(made.id, "2026-12-30")]);
      // This week has nothing of it: it hasn't started.
      expect(db.writes).toHaveLength(0);
    });

    it("stopping a rule takes away today's unchecked task and the ones to come, and keeps the rest", async () => {
      put(cellId(0), { status: "in-progress", items: [given(MON)] });
      put(cellId(1), { status: "in-progress", items: [own, given(TUE)] });
      put(cellId(2), { status: "in-progress", items: [given(WED), own] });
      showWeek(W52);
      stop = startRepeatSync();
      await settled();
      expect(shownIds(cellId(3))).toHaveLength(1);

      expect(await stopRepeat("uni", "r1")).toBe(true);
      await settled();
      expect(rulesOf()).toEqual([]);
      // Monday passed: what was pending there still is.
      expect(storedIds(cellId(0))).toEqual([given(MON).id]);
      expect(storedIds(cellId(1))).toEqual(["own"]);
      // A day to come that was already stored follows the rule too: left as it was, its
      // task would be pending once Wednesday passed without the app being opened.
      expect(shownIds(cellId(2))).toEqual(["own"]);
      expect(storedIds(cellId(2))).toEqual(["own"]);
      // One that was only shown stays that way: nothing is stored for it.
      expect(shownIds(cellId(3))).toEqual([]);
      expect(stored(cellId(3))).toBeUndefined();
    });

    it("a day to come that is stored takes the new text of its rule, and keeps what the user did", async () => {
      const mine = given(WED, { text: "Repasar SOLO el tema 2" }, "r2");
      put(cellId(2), { status: "in-progress", items: [given(WED), mine, own] });
      setTracks(track("uni", [rule(), rule({ id: "r2", text: "Otra" })]));
      showWeek(W52);
      stop = startRepeatSync();
      await settled();

      expect(await changeRepeat("uni", "r1", { text: "Repasar tema 3", days: [0, 1, 2, 3, 4] })).toBe(true);
      await settled();
      expect((stored(cellId(2))?.items as Item[]).map((i) => i.text)).toEqual(["Repasar tema 3", "Repasar SOLO el tema 2", "Leer cap. 5"]);
    });

    it("stopping a rule keeps the tasks of it that are done", async () => {
      const done = given(TUE, { done: true, completedAt: 5 });
      put(cellId(1), { status: "done", completed_at: 5, items: [done] });
      showWeek(W52);
      stop = startRepeatSync();
      await stopRepeat("uni", "r1");
      await settled();
      expect(stored(cellId(1))).toMatchObject({ items: [done], status: "done" });
    });

    it("other days for a rule: today and the days to come follow, the days that passed stay", async () => {
      showWeek(W52);
      stop = startRepeatSync();
      await settled();
      expect(storedIds(cellId(1))).toHaveLength(1);

      // Only Mondays and Saturdays from now on.
      expect(await changeRepeat("uni", "r1", { text: "Repasar apuntes", days: [0, 5] })).toBe(true);
      await settled();
      expect(rulesOf()[0]).toMatchObject({ days: [0, 5], start: TUE });
      expect(storedIds(cellId(0))).toEqual([given(MON).id]);
      expect(storedIds(cellId(1))).toEqual([]);
      expect(shownIds(cellId(2))).toEqual([]);
      expect(shownIds(cellId(5))).toEqual([given("2026-12-26").id]);
    });

    it("another text for a rule: the tasks not done yet take it, from today on", async () => {
      put(cellId(0), { status: "in-progress", items: [given(MON)] });
      put(cellId(1), { status: "in-progress", items: [given(TUE)] });
      showWeek(W52);
      stop = startRepeatSync();
      await settled();

      await changeRepeat("uni", "r1", { text: "Repasar", days: [0, 1, 2, 3, 4] });
      await settled();
      const texts = (id: string) => ((stored(id)?.items as Item[] | null) ?? []).map((i) => i.text);
      expect(texts(cellId(0))).toEqual(["Repasar apuntes"]);
      expect(texts(cellId(1))).toEqual(["Repasar"]);
      expect(useGridStore.getState().cells[cellId(2)].items?.[0].text).toBe("Repasar");
    });

    it("a rule that couldn't be saved is undone, with the task it had given today", async () => {
      setTracks(track("uni"));
      put(cellId(1), { status: "in-progress", items: [own] });
      showWeek(W52);
      stop = startRepeatSync();
      vi.mocked(trackQueries.updateTrack).mockRejectedValueOnce(new Error("offline"));

      expect(await startRepeat(useTrackStore.getState().tracks[0], { text: "Repasar", days: [1, 2] })).toBe(false);
      await settled();
      expect(rulesOf()).toEqual([]);
      expect(toasts()).toContain(REPEAT_SAVE_ERROR);
      expect(storedIds(cellId(1))).toEqual(["own"]);
      expect(shownIds(cellId(2))).toEqual([]);
    });

    it("stores a day that was shown as a day to come once it arrives", async () => {
      showWeek(W52);
      stop = startRepeatSync();
      await settled();
      expect(shownIds(cellId(2))).toEqual([given(WED).id]);
      expect(stored(cellId(2))).toBeUndefined();

      // Wednesday comes with the app still open.
      vi.setSystemTime(new Date(2026, 11, 23, 8, 0, 0));
      await storeArrivedDays();
      expect(storedIds(cellId(2))).toEqual([given(WED).id]);
      expect(stored(cellId(3))).toBeUndefined();

      const writes = db.writes.length;
      await storeArrivedDays();
      expect(db.writes).toHaveLength(writes);
    });

    it("plans this week from the start when the grid shows another one", async () => {
      put(cellId(1), { status: "in-progress", items: [own] });
      showWeek(W53);
      stop = startRepeatSync();
      await settled();
      expect(storedIds(cellId(1))).toEqual(["own", given(TUE).id]);
      expect(shownIds(cellId(0, W53))).toEqual([given(NEXT_MON).id]);
      expect(stored(cellId(0, W53))).toBeUndefined();
    });

    it("stops planning when it is told to", async () => {
      useGridStore.setState({ weekId: W52, cells: {}, loading: true, loadedWeekId: null });
      stop = startRepeatSync();
      stop();
      stop = null;
      showWeek(W52);
      await settled();
      expect(db.writes).toHaveLength(0);
      expect(shownIds(cellId(2))).toEqual([]);
    });
  });
});
