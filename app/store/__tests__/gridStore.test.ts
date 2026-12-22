import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell } from "@/app/lib/types";

// The stores talk to Supabase only through these modules: replace them.
vi.mock("@/app/db/queries/cells", () => ({
  getCellsForWeek: vi.fn(),
  upsertCellFields: vi.fn(),
  saveCellItems: vi.fn(),
  ghostifyWeek: vi.fn(),
  ghostifyAllPastWeeks: vi.fn(),
}));
vi.mock("@/app/db/queries/tracks", () => ({
  getActiveTracks: vi.fn(),
  createTrack: vi.fn(),
  updateTrack: vi.fn(),
  archiveTrack: vi.fn(),
  seedDefaultTracks: vi.fn(),
  reorderTracks: vi.fn(),
}));
vi.mock("@/app/db/queries/bossResults", () => ({
  getBossResults: vi.fn(async () => []),
  getTracksForBossHistory: vi.fn(async () => []),
  getDoneCellsForWeeks: vi.fn(async () => []),
  upsertBossResults: vi.fn(async () => []),
  markBossResultsSeenUpTo: vi.fn(async () => {}),
}));

const W51 = "2026-W51";
const W52 = "2026-W52";
const cellOf = (weekId: string, dayIndex = 0): Cell => ({
  id: `t_${weekId}_${dayIndex}`,
  trackId: "t",
  weekId,
  dayIndex,
  status: "done",
});

/** A promise settled by hand, to choose the order in which requests answer. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A fresh copy of the stores: they keep per-page-load state in their modules. */
async function setup() {
  vi.resetModules();
  vi.clearAllMocks();
  const queries = await import("@/app/db/queries/cells");
  const { useGridStore, WEEK_LOAD_ERROR } = await import("@/app/store/gridStore");
  const { useToastStore } = await import("@/app/store/toastStore");
  vi.mocked(queries.ghostifyAllPastWeeks).mockResolvedValue(undefined);
  const getCells = vi.mocked(queries.getCellsForWeek);
  const messages = () => useToastStore.getState().toasts.map((t) => t.message);
  return { getCells, useGridStore, WEEK_LOAD_ERROR, messages };
}

describe("gridStore.loadWeek errors", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("a failed load sets loadError and a toast, and never rejects", async () => {
    const { getCells, useGridStore, WEEK_LOAD_ERROR, messages } = await setup();
    getCells.mockRejectedValueOnce(new Error("offline"));

    await expect(useGridStore.getState().loadWeek(W51)).resolves.toBeUndefined();

    expect(useGridStore.getState()).toMatchObject({
      weekId: W51,
      cells: {},
      loading: false,
      loadError: WEEK_LOAD_ERROR,
    });
    expect(messages()).toEqual([WEEK_LOAD_ERROR]);
  });

  it("a week that loads empty isn't an error", async () => {
    const { getCells, useGridStore, messages } = await setup();
    getCells.mockResolvedValueOnce([]);

    await useGridStore.getState().loadWeek(W51);

    expect(useGridStore.getState()).toMatchObject({ cells: {}, loading: false, loadError: null });
    expect(messages()).toEqual([]);
  });

  it("retryWeek keeps the error while it loads, then clears it, its toast included", async () => {
    const { getCells, useGridStore, WEEK_LOAD_ERROR, messages } = await setup();
    getCells.mockRejectedValueOnce(new Error("offline"));
    await useGridStore.getState().loadWeek(W51);

    const answer = deferred<Cell[]>();
    getCells.mockReturnValueOnce(answer.promise);
    const retry = useGridStore.getState().retryWeek();

    expect(getCells).toHaveBeenLastCalledWith(W51);
    expect(useGridStore.getState()).toMatchObject({ loading: true, loadError: WEEK_LOAD_ERROR });

    const cell = cellOf(W51);
    answer.resolve([cell]);
    await retry;

    expect(useGridStore.getState()).toMatchObject({
      weekId: W51,
      cells: { [cell.id]: cell },
      loading: false,
      loadError: null,
    });
    expect(messages()).toEqual([]);
  });

  it("a retry that fails again leaves the error up, with a single toast", async () => {
    const { getCells, useGridStore, WEEK_LOAD_ERROR, messages } = await setup();
    getCells.mockRejectedValue(new Error("offline"));

    await useGridStore.getState().loadWeek(W51);
    await useGridStore.getState().retryWeek();

    expect(useGridStore.getState()).toMatchObject({ loading: false, loadError: WEEK_LOAD_ERROR });
    expect(messages()).toEqual([WEEK_LOAD_ERROR]);
  });

  it("opening another week clears the error at once", async () => {
    const { getCells, useGridStore } = await setup();
    getCells.mockRejectedValueOnce(new Error("offline"));
    await useGridStore.getState().loadWeek(W51);

    getCells.mockReturnValueOnce(deferred<Cell[]>().promise);
    useGridStore.getState().nextWeek();

    expect(useGridStore.getState()).toMatchObject({ weekId: W52, loading: true, loadError: null });
  });

  it("the failure of a week the user already left is ignored", async () => {
    const { getCells, useGridStore, messages } = await setup();
    const left = deferred<Cell[]>();
    getCells.mockReturnValueOnce(left.promise);
    const first = useGridStore.getState().loadWeek(W51);
    const cell = cellOf(W52);
    getCells.mockResolvedValueOnce([cell]);
    await useGridStore.getState().loadWeek(W52);

    left.reject(new Error("timeout"));
    await first;

    expect(useGridStore.getState()).toMatchObject({
      weekId: W52,
      cells: { [cell.id]: cell },
      loading: false,
      loadError: null,
    });
    expect(messages()).toEqual([]);
  });

  it("an older request of the same week can't hide the cells a newer one loaded", async () => {
    const { getCells, useGridStore, messages } = await setup();
    const older = deferred<Cell[]>();
    getCells.mockReturnValueOnce(older.promise);
    const first = useGridStore.getState().loadWeek(W51);
    const cell = cellOf(W51);
    getCells.mockResolvedValueOnce([cell]);
    await useGridStore.getState().loadWeek(W51);

    older.reject(new Error("timeout"));
    await first;

    expect(useGridStore.getState()).toMatchObject({
      cells: { [cell.id]: cell },
      loading: false,
      loadError: null,
    });
    expect(messages()).toEqual([]);
  });
});

describe("gridStore.loadWeek and saves", () => {
  it("a cell saved while its week loads isn't replaced by the older rows of that load", async () => {
    const { getCells, useGridStore } = await setup();
    const { saveCellItems } = await import("@/app/db/queries/cells");
    const old = (id: string) => ({ id, text: id, done: false });
    const stored: Cell = { ...cellOf(W51), status: "empty", items: [old("a")] };
    const saved: Cell = { ...stored, items: [old("a"), old("scanned")] };
    const other = cellOf(W51, 1);
    vi.mocked(saveCellItems).mockResolvedValueOnce(saved);

    const answer = deferred<Cell[]>();
    getCells.mockReturnValueOnce(answer.promise);
    const load = useGridStore.getState().loadWeek(W51);
    await useGridStore.getState().saveTasksForWeek("t", W51, 0, saved.items ?? []);
    answer.resolve([stored, other]); // read before the save
    await load;

    expect(useGridStore.getState()).toMatchObject({ loading: false, loadError: null });
    expect(useGridStore.getState().cells).toEqual({ [saved.id]: saved, [other.id]: other });
  });
});
