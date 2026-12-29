import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GymWeekSummary } from "@/app/lib/gymSummary";
import type { Item, Track, TrackConfig } from "@/app/lib/types";

// The real stores and the real queries of the cells run against this fake Supabase client:
// a table of cells whose upsert follows `ignoreDuplicates` (on conflict do nothing), and
// save_cell_items. What the gym tracker wrote and the boss history come from mocks.
type Row = Record<string, unknown> & { id: string };
const db = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown> & { id: string }>(),
  userId: "user-1",
  failWrites: false,
  failReads: false,
  inserts: 0,
  /** Runs once, when an insert reaches the server. */
  onInsert: null as null | (() => void),
}));

vi.mock("@/app/lib/supabase", () => {
  const answer = (data: Row[]) => {
    const all = Promise.resolve({ data, error: null });
    return Object.assign(all, { single: async () => ({ data: data[0], error: null }) });
  };
  const select = () => {
    const filters: ((row: Row) => boolean)[] = [];
    const query = {
      eq: (column: string, value: unknown) => (filters.push((r) => r[column] === value), query),
      then: (resolve: (answer: unknown) => void) =>
        resolve(
          db.failReads
            ? { data: null, error: new Error("offline") }
            : { data: [...db.rows.values()].filter((r) => filters.every((f) => f(r))), error: null }
        ),
    };
    return query;
  };
  const upsert = (input: Row | Row[], options: { ignoreDuplicates?: boolean }) => ({
    select: () => {
      if (options.ignoreDuplicates) {
        db.inserts++;
        db.onInsert?.();
        db.onInsert = null;
      }
      if (db.failWrites) {
        const failed = { data: null, error: new Error("offline") };
        return Object.assign(Promise.resolve(failed), { single: async () => failed });
      }
      const written: Row[] = [];
      for (const row of [input].flat()) {
        const prev = db.rows.get(row.id);
        if (prev && options.ignoreDuplicates) continue;
        const next = { session: null, items: null, reflection: null, ...prev, ...row };
        db.rows.set(row.id, next);
        written.push(next);
      }
      return answer(written);
    },
  });
  const rpc = async (_name: string, a: Record<string, unknown>) => {
    const id = a.p_id as string;
    const row: Row = {
      session: null, reflection: null, completed_at: null, ...db.rows.get(id), id, user_id: db.userId,
      track_id: a.p_track_id, week_id: a.p_week_id, day_index: a.p_day_index, status: a.p_status, items: a.p_items,
    };
    db.rows.set(id, row);
    return { data: row, error: null };
  };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: { user: { id: db.userId } } }, error: null }) },
      from: () => ({ select, upsert }),
      rpc,
    },
  };
});
vi.mock("@/app/db/queries/tracks", () => ({ getActiveTracks: vi.fn(), updateTrack: vi.fn() }));
vi.mock("@/app/db/queries/gymSummaries", () => ({ getGymWeekSummaries: vi.fn() }));
vi.mock("@/app/db/queries/bossResults", () => ({
  getBossResults: vi.fn(),
  getTracksForBossHistory: vi.fn(),
  getDoneCellsForWeeks: vi.fn(),
  upsertBossResults: vi.fn(),
  markBossResultsSeenUpTo: vi.fn(),
}));

const { GYM_UNDO_ERROR, markTrainedDays, resetGymSync, startGymSync } = await import("@/app/features/gym/gymSync");
const { useGridStore, cellsSettled } = await import("@/app/store/gridStore");
const { useTrackStore } = await import("@/app/store/trackStore");
const { useGymStore } = await import("@/app/store/gymStore");
const { useBossStore } = await import("@/app/store/bossStore");
const { useBossHits, resetBossHits } = await import("@/app/store/bossHitStore");
const { useToastStore } = await import("@/app/store/toastStore");
const { getGymWeekSummaries } = await import("@/app/db/queries/gymSummaries");
const boss = await import("@/app/db/queries/bossResults");

// Today is Friday 25 December 2026: day 4 of 2026-W52, whose Monday is the 21st.
const W51 = "2026-W51";
const W52 = "2026-W52";
const cellId = (dayIndex: number, weekId = W52, trackId = "gym") => `${trackId}_${weekId}_${dayIndex}`;
const flush = () => new Promise((resolve) => setImmediate(resolve));

const track = (id: string, name: string, config: Partial<TrackConfig> = {}, createdAt = 0): Track => ({
  id, name, color: "#10B981", icon: "💪", weeklyTarget: 5, createdAt, order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {}, ...config },
});
const summary = (weekKey: string, completedDates: string[], startedDates: string[] = []): GymWeekSummary => ({
  weekKey, goalDays: 4, completedDates, startedDates, volumeKg: 0, volumeEstimated: false,
  streakWeeks: 0, records: [], lastCompletedAt: null, updatedAt: null,
});

function put(id: string, fields: Partial<Row> = {}) {
  const [track_id, week_id, day_index] = id.split("_");
  db.rows.set(id, {
    id, user_id: "user-1", track_id, week_id, day_index: Number(day_index),
    status: "empty", completed_at: null, session: null, items: null, reflection: null, ...fields,
  });
}
const setTracks = (...tracks: Track[]) => useTrackStore.setState({ tracks, status: "ready", loaded: true });
const setGym = (...weeks: GymWeekSummary[]) =>
  useGymStore.setState({ weeks, status: "ready", userId: "user-1", loadedAt: Date.now() });
const statusOf = (id: string) => db.rows.get(id)?.status;
const shown = (id: string) => useGridStore.getState().cells[id]?.status;
const toasts = () => useToastStore.getState().toasts.map((t) => t.message);
const pressUndo = () => useToastStore.getState().toasts[0].action!.run();

let stop: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T18:00:00-05:00"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(db, { userId: "user-1", failWrites: false, failReads: false, inserts: 0, onInsert: null });
  db.rows.clear();
  resetGymSync();
  resetBossHits();
  useToastStore.setState({ toasts: [] });
  useGridStore.setState({
    weekId: W52, cells: {}, savingCells: {}, loading: false, loadedWeekId: W52, loadError: null, _startupGhostDone: true,
  });
  useGymStore.setState({ weeks: [], status: "idle", userId: null, loadedAt: null });
  useBossStore.setState({ results: {}, status: "idle", syncedWeekId: null });
  setTracks(track("gym", "Gym"), track("uni", "Universidad"));
});

afterEach(async () => {
  stop?.();
  stop = null;
  await cellsSettled();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a completed workout marks its day", () => {
  it("in the gym's track, in the database and on screen, and says so", async () => {
    setGym(summary("2026-12-21", ["2026-12-25"]));
    await markTrainedDays([W52]);
    expect(statusOf(cellId(4))).toBe("done");
    expect(db.rows.get(cellId(4))).toMatchObject({ user_id: "user-1", track_id: "gym", week_id: W52, day_index: 4, completed_at: Date.now() });
    expect(shown(cellId(4))).toBe("done");
    expect(db.rows.size).toBe(1);
    expect(toasts()).toEqual(["«Gym» marcado por tu entreno de hoy."]);
    expect(useBossHits.getState()).toMatchObject({ count: 1, kind: "day" });
  });

  it("every trained day of the week with one write and one toast", async () => {
    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-23", "2026-12-25"], ["2026-12-24"]));
    await markTrainedDays([W52]);
    expect([...db.rows.keys()]).toEqual([cellId(0), cellId(2), cellId(4)]);
    expect(db.inserts).toBe(1);
    expect(toasts()).toEqual(["«Gym» marcado por 3 entrenos."]);
  });

  it("not in the weeks nobody asked for", async () => {
    setGym(summary("2026-12-14", ["2026-12-15"]), summary("2026-12-21", ["2026-12-21"]));
    await markTrainedDays([W52]);
    expect([...db.rows.keys()]).toEqual([cellId(0)]);
    expect(toasts()).toEqual(["«Gym» marcado por tu entreno del lunes 21."]);
  });

  it("not while the gym isn't connected, or without a track for it", async () => {
    setGym(summary("2026-12-21", ["2026-12-21"]));
    useGymStore.setState({ status: "absent" });
    await markTrainedDays([W52]);
    useGymStore.setState({ status: "ready" });
    setTracks(track("gym", "Gym", { followsGym: false }), track("uni", "Universidad"));
    await markTrainedDays([W52]);
    expect(db.inserts).toBe(0);
  });

  it("not with the workouts of another account", async () => {
    setGym(summary("2026-12-21", ["2026-12-21"]));
    db.userId = "user-2";
    await markTrainedDays([W52]);
    expect(db.inserts).toBe(0);
    db.userId = "user-1";
    await markTrainedDays([W52]);
    expect(statusOf(cellId(0))).toBe("done");
  });
});

describe("what the user did stays", () => {
  const pending: Item[] = [{ id: "a", text: "Pierna", done: false }];

  it.each([
    ["with pending tasks", { status: "in-progress", items: pending }],
    ["unmarked by hand", { status: "empty" }],
    ["done with a note", { status: "done", completed_at: 5, reflection: { rating: 3, notes: "Duro" } }],
  ])("a day %s, on screen or only in the database", async (_, fields) => {
    put(cellId(0), fields);
    const before = { ...db.rows.get(cellId(0))! };
    setGym(summary("2026-12-21", ["2026-12-21"]));
    // The page doesn't know that row: another device wrote it after the week was loaded.
    await markTrainedDays([W52]);
    expect(db.rows.get(cellId(0))).toEqual(before);
    expect(shown(cellId(0))).toBe(fields.status);
    expect(toasts()).toEqual([]);
    // Now it does.
    resetGymSync();
    await markTrainedDays([W52]);
    expect(db.inserts).toBe(1);
    expect(db.rows.get(cellId(0))).toEqual(before);
  });

  it("«Deshacer» unmarks it, and it isn't marked again, not even after reloading", async () => {
    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-22"]));
    await markTrainedDays([W52]);
    pressUndo();
    await flush();
    await cellsSettled();
    expect([statusOf(cellId(0)), statusOf(cellId(1))]).toEqual(["empty", "empty"]);

    resetGymSync();
    useGridStore.setState({ cells: {} });
    await markTrainedDays([W52]);
    expect([statusOf(cellId(0)), statusOf(cellId(1))]).toEqual(["empty", "empty"]);
  });

  it("says when «Deshacer» couldn't be stored, and the day stays marked", async () => {
    setGym(summary("2026-12-21", ["2026-12-21"]));
    await markTrainedDays([W52]);
    db.failWrites = true;
    pressUndo();
    await flush();
    await flush();
    expect(toasts()).toContain(GYM_UNDO_ERROR);
    expect(shown(cellId(0))).toBe("done");
  });

  it("a task added while the day was being marked wins", async () => {
    setGym(summary("2026-12-21", ["2026-12-21"]));
    db.onInsert = () => void useGridStore.getState().saveTasks("gym", 0, pending);
    const seen = new Set<string | undefined>();
    const stopLooking = useGridStore.subscribe(() => seen.add(shown(cellId(0))));
    await markTrainedDays([W52]);
    await cellsSettled();
    stopLooking();
    expect([...seen]).toEqual(["in-progress"]); // not even for a moment is it done
    expect(statusOf(cellId(0))).toBe("in-progress");
    expect(toasts()).toEqual([]);
    expect(useBossHits.getState().count).toBe(0);
  });

  it("a day whose tasks «en bucle» haven't been stored yet waits for them", async () => {
    setTracks(track("gym", "Gym", { repeats: [{ id: "r1", text: "Estirar", days: [0], start: "2026-12-01" }] }));
    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-22"]));
    await markTrainedDays([W52]);
    expect([...db.rows.keys()]).toEqual([cellId(1)]);
  });
});

describe("writes", () => {
  it("asks for each day once, and again only if it failed", async () => {
    setGym(summary("2026-12-21", ["2026-12-21"]));
    db.failWrites = true;
    await expect(markTrainedDays([W52])).rejects.toThrow("offline");
    expect(toasts()).toEqual([]);
    db.failWrites = false;
    await Promise.all([markTrainedDays([W52]), markTrainedDays([W52])]);
    await markTrainedDays([W52]);
    expect(db.inserts).toBe(2);
    expect(statusOf(cellId(0))).toBe("done");
  });

  it("shows what it stored even if the other days can't be read", async () => {
    put(cellId(0));
    db.failReads = true;
    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-22"]));
    await markTrainedDays([W52]);
    expect(shown(cellId(1))).toBe("done");
    expect(toasts()).toEqual(["«Gym» marcado por tu entreno del martes 22."]);
  });
});

describe("startGymSync", () => {
  it("waits for the week, and marks when a new workout is read", async () => {
    put(cellId(0));
    useGridStore.setState({ loading: true, loadedWeekId: null });
    setGym(summary("2026-12-21", ["2026-12-21"]));
    stop = startGymSync();
    await flush();
    expect(db.inserts).toBe(0);
    await useGridStore.getState().loadWeek(W52);
    await flush();
    expect(db.inserts).toBe(0); // the week brought a row for that day

    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-25"]));
    await flush();
    expect(statusOf(cellId(4))).toBe("done");
    expect(statusOf(cellId(0))).toBe("empty");
  });

  it("marks when the user chooses the track, and nothing after stopping", async () => {
    setTracks(track("fz", "Fuerza"));
    setGym(summary("2026-12-21", ["2026-12-21"]));
    stop = startGymSync();
    await flush();
    expect(db.inserts).toBe(0);
    setTracks(track("fz", "Fuerza", { followsGym: true }));
    await flush();
    expect(statusOf(cellId(0, W52, "fz"))).toBe("done");
    stop();
    setGym(summary("2026-12-21", ["2026-12-21", "2026-12-22"]));
    await flush();
    expect(db.inserts).toBe(1);
  });

  it("counts Sunday's workout for the boss of the week that ended", async () => {
    vi.setSystemTime(new Date("2026-12-21T09:00:00-05:00")); // Monday
    const created = new Date("2026-12-14T08:00:00-05:00").getTime();
    setTracks(track("gym", "Gym", {}, created), track("new", "Fuerza", { followsGym: false }, created));
    vi.mocked(getGymWeekSummaries).mockResolvedValue([summary("2026-12-14", ["2026-12-20"])]);
    vi.mocked(boss.getTracksForBossHistory).mockResolvedValue([{ id: "gym", weeklyTarget: 1, createdAt: created }]);
    vi.mocked(boss.getBossResults).mockResolvedValue([]);
    vi.mocked(boss.getDoneCellsForWeeks).mockImplementation(async (weekIds) =>
      [...db.rows.values()]
        .filter((r) => r.status === "done" && weekIds.includes(r.week_id as string))
        .map((r) => ({ weekId: r.week_id as string, trackId: r.track_id as string }))
    );
    vi.mocked(boss.upsertBossResults).mockImplementation(async (results) =>
      results.map((r) => ({ ...r, resolvedAt: 1, seenAt: 1 }))
    );

    stop = startGymSync();
    await useBossStore.getState().sync();
    expect(statusOf(cellId(6, W51))).toBe("done");
    expect(useBossStore.getState().results[W51]).toMatchObject({ doneCells: 1, tier: "victory" });
    expect(toasts()).toEqual(["«Gym» marcado por tu entreno del domingo 20."]);
  });

  it("not in a week before the track existed", async () => {
    setTracks(track("gym", "Gym", {}, new Date("2026-12-22T08:00:00-05:00").getTime()));
    setGym(summary("2026-12-14", ["2026-12-20"]), summary("2026-12-21", ["2026-12-21"]));
    await markTrainedDays([W51, W52]);
    expect([...db.rows.keys()]).toEqual([cellId(0)]);
  });
});
