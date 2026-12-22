import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Track } from "@/app/lib/types";
import type { ActiveSession } from "@/app/store/activeSessionStore";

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

const trackOf = (id: string): Track => ({
  id,
  name: id,
  color: "#8B5CF6",
  icon: "🎸",
  weeklyTarget: 7,
  config: {
    kind: "session-based",
    sessionMode: { hasTimer: true },
    reflectionLevel: "none",
    reflectionFields: {},
  },
  createdAt: 0,
  order: 0,
});
const cellOf = (trackId: string, weekId: string, dayIndex: number, extra: Partial<Cell> = {}): Cell => ({
  id: `${trackId}_${weekId}_${dayIndex}`,
  trackId,
  weekId,
  dayIndex,
  status: "empty",
  ...extra,
});

/** 25 min recorded on Sunday of W51, paused, with drafts. */
const SESSION: ActiveSession = {
  trackId: "guitar",
  weekId: W51,
  dayIndex: 6,
  startedAt: null,
  accumulatedMs: 25 * 60 * 1000,
  isPaused: true,
  metricValue: "96",
  firstStartedAt: new Date("2026-12-20T18:00:00-05:00").getTime(),
  notes: "Escalas",
  feeling: "solid",
};
/** The session's cell as stored: already done once, which an "empty" cell would hide. */
const STORED = cellOf("guitar", W51, 6, { status: "done", reflection: { metric: 92, notes: "Arpegios" } });
/** The cell whose modal shows "Ir a esa sesión". */
const FROM = cellOf("meditate", W52, 0);

/** A promise settled by hand, to choose when a request answers. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A fresh copy of the stores with `visibleWeek` loaded (or failed, with
 *  `visibleWeekFails`), the session in progress and FROM's modal open. */
async function setup({ visibleWeek = W52, visibleWeekFails = false } = {}) {
  vi.resetModules();
  vi.clearAllMocks();
  const queries = await import("@/app/db/queries/cells");
  const { useGridStore, WEEK_LOAD_ERROR } = await import("@/app/store/gridStore");
  const { useActiveSessionStore } = await import("@/app/store/activeSessionStore");
  const { useTrackStore } = await import("@/app/store/trackStore");
  const { useUIStore } = await import("@/app/store/uiStore");
  const { useToastStore } = await import("@/app/store/toastStore");
  const { openActiveSessionModal } = await import("@/app/features/activity/openActiveSession");
  vi.mocked(queries.ghostifyAllPastWeeks).mockResolvedValue(undefined);
  const getCells = vi.mocked(queries.getCellsForWeek);

  if (visibleWeekFails) getCells.mockRejectedValueOnce(new Error("offline"));
  else getCells.mockResolvedValueOnce([]);
  await useGridStore.getState().loadWeek(visibleWeek);
  getCells.mockClear();
  useTrackStore.setState({ tracks: [trackOf("guitar"), trackOf("meditate")], status: "ready", loaded: true });
  useActiveSessionStore.setState({ session: SESSION, userId: "user" });
  useUIStore.getState().openActivityModal(trackOf("meditate"), FROM);

  return {
    openActiveSessionModal,
    getCells,
    useGridStore,
    useActiveSessionStore,
    useUIStore,
    WEEK_LOAD_ERROR,
    messages: () => useToastStore.getState().toasts.map((t) => t.message),
    openCell: () => {
      const { modal } = useUIStore.getState();
      return modal?.kind === "activity" ? modal.cell : null;
    },
    expectNothingWritten: () => {
      expect(useActiveSessionStore.getState().session).toEqual(SESSION);
      expect(queries.upsertCellFields).not.toHaveBeenCalled();
      expect(queries.saveCellItems).not.toHaveBeenCalled();
    },
  };
}

describe("openActiveSessionModal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("brings the session's week on screen and opens its stored cell", async () => {
    const t = await setup();
    const answer = deferred<Cell[]>();
    t.getCells.mockReturnValueOnce(answer.promise);

    const opening = t.openActiveSessionModal();
    expect(t.useGridStore.getState()).toMatchObject({ weekId: W51, loading: true });
    expect(t.openCell()).toEqual(FROM); // still there while it loads

    answer.resolve([STORED]);
    await expect(opening).resolves.toBe(true);
    expect(t.openCell()).toEqual(STORED);
    t.expectNothingWritten();
  });

  it("opens an empty cell when the week loaded without a row for it", async () => {
    const t = await setup();
    t.getCells.mockResolvedValueOnce([]);

    await expect(t.openActiveSessionModal()).resolves.toBe(true);
    expect(t.openCell()).toEqual(cellOf("guitar", W51, 6));
  });

  it("asks for nothing when the week is already on screen", async () => {
    const t = await setup({ visibleWeek: W51 });
    t.useGridStore.setState({ cells: { [STORED.id]: STORED } });

    await expect(t.openActiveSessionModal()).resolves.toBe(true);
    expect(t.getCells).not.toHaveBeenCalled();
    expect(t.openCell()).toEqual(STORED);
  });

  it("a week that fails to load opens no cell, closes the modal of the other week and keeps the session", async () => {
    const t = await setup();
    t.getCells.mockRejectedValueOnce(new Error("offline"));

    await expect(t.openActiveSessionModal()).resolves.toBe(false);

    // gridStore saves to the week on screen: no modal of W52 may stay open on W51.
    expect(t.useUIStore.getState().modal).toBeNull();
    expect(t.useGridStore.getState()).toMatchObject({
      weekId: W51,
      cells: {},
      loading: false,
      loadError: t.WEEK_LOAD_ERROR,
    });
    expect(t.messages()).toEqual([t.WEEK_LOAD_ERROR]);
    t.expectNothingWritten();
  });

  it("the session can be opened once the failed week loads", async () => {
    const t = await setup();
    t.getCells.mockRejectedValueOnce(new Error("offline"));
    await t.openActiveSessionModal();

    t.getCells.mockResolvedValueOnce([STORED]);
    await t.useGridStore.getState().retryWeek();

    await expect(t.openActiveSessionModal()).resolves.toBe(true);
    expect(t.openCell()).toEqual(STORED);
    t.expectNothingWritten();
  });

  it("a modal opened meanwhile that isn't an activity survives the failure", async () => {
    const t = await setup();
    const answer = deferred<Cell[]>();
    t.getCells.mockReturnValueOnce(answer.promise);
    const opening = t.openActiveSessionModal();
    t.useUIStore.getState().openAddTrackModal();

    answer.reject(new Error("offline"));
    await expect(opening).resolves.toBe(false);
    expect(t.useUIStore.getState().modal).toEqual({ kind: "addTrack" });
  });

  describe("when the session's week is on screen but failed to load", () => {
    it("asks for it again and opens the stored cell", async () => {
      const t = await setup({ visibleWeek: W51, visibleWeekFails: true });
      t.getCells.mockResolvedValueOnce([STORED]);

      await expect(t.openActiveSessionModal()).resolves.toBe(true);
      expect(t.getCells).toHaveBeenCalledExactlyOnceWith(W51);
      expect(t.openCell()).toEqual(STORED);
      expect(t.messages()).toEqual([]);
    });

    it("opens nothing if it fails again", async () => {
      const t = await setup({ visibleWeek: W51, visibleWeekFails: true });
      t.getCells.mockRejectedValueOnce(new Error("offline"));

      await expect(t.openActiveSessionModal()).resolves.toBe(false);
      expect(t.useUIStore.getState().modal).toBeNull();
      expect(t.useGridStore.getState().loadError).toBe(t.WEEK_LOAD_ERROR);
      expect(t.messages()).toEqual([t.WEEK_LOAD_ERROR]);
      t.expectNothingWritten();
    });

    it("waits for a retry already in flight instead of asking twice", async () => {
      const t = await setup({ visibleWeek: W51, visibleWeekFails: true });
      const answer = deferred<Cell[]>();
      t.getCells.mockReturnValueOnce(answer.promise);
      void t.useGridStore.getState().retryWeek();

      const opening = t.openActiveSessionModal();
      answer.resolve([STORED]);

      await expect(opening).resolves.toBe(true);
      expect(t.getCells).toHaveBeenCalledTimes(1);
      expect(t.openCell()).toEqual(STORED);
    });
  });

  it("does nothing if the user moves to another week while it loads", async () => {
    const t = await setup();
    const answer = deferred<Cell[]>();
    t.getCells.mockReturnValueOnce(answer.promise);
    const opening = t.openActiveSessionModal();

    // Closed the modal, went back and opened a cell there.
    t.useUIStore.getState().closeModal();
    t.getCells.mockResolvedValueOnce([]);
    await t.useGridStore.getState().loadWeek(W52);
    t.useUIStore.getState().openActivityModal(trackOf("meditate"), FROM);
    answer.resolve([STORED]);

    await expect(opening).resolves.toBe(false);
    expect(t.useGridStore.getState().weekId).toBe(W52);
    expect(t.openCell()).toEqual(FROM);
    t.expectNothingWritten();
  });

  it("closes the modal of the other week if the session ended in another tab meanwhile", async () => {
    const t = await setup();
    const answer = deferred<Cell[]>();
    t.getCells.mockReturnValueOnce(answer.promise);
    const opening = t.openActiveSessionModal();
    t.useActiveSessionStore.getState().clearSession();
    answer.resolve([STORED]);

    await expect(opening).resolves.toBe(false);
    expect(t.useGridStore.getState().weekId).toBe(W51);
    expect(t.useUIStore.getState().modal).toBeNull();
  });
});
