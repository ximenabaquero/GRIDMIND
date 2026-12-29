import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BossResult, BossResultData } from "@/app/lib/types";

// The store talks to Supabase only through this module: replace it.
vi.mock("@/app/db/queries/bossResults", () => ({
  getBossResults: vi.fn(),
  getTracksForBossHistory: vi.fn(),
  getDoneCellsForWeeks: vi.fn(),
  upsertBossResults: vi.fn(),
  markBossResultsSeenUpTo: vi.fn(),
}));

const at = (iso: string) => new Date(iso).getTime();
const SATURDAY_W51 = "2026-12-19T11:00:00-05:00"; // today is in 2026-W51 (Bogotá)
const CREATED_IN_W48 = at("2026-11-23T10:00:00-05:00"); // Monday of 2026-W48: a full first week

/** A fresh copy of the stores and mocks: the store keeps per-page-load state in its module. */
async function setup() {
  vi.resetModules();
  vi.clearAllMocks(); // the mocked query module outlives resetModules: forget earlier calls
  const queries = await import("@/app/db/queries/bossResults");
  const { useBossStore, BOSS_HISTORY_ERROR } = await import("@/app/store/bossStore");
  const { useUIStore } = await import("@/app/store/uiStore");
  const { useToastStore } = await import("@/app/store/toastStore");

  vi.mocked(queries.getTracksForBossHistory).mockResolvedValue([
    { id: "a", weeklyTarget: 5, createdAt: CREATED_IN_W48, archivedAt: null },
  ]);
  vi.mocked(queries.getBossResults).mockResolvedValue([]);
  vi.mocked(queries.getDoneCellsForWeeks).mockImplementation(async (weekIds) =>
    weekIds.flatMap((weekId) => Array.from({ length: 4 }, () => ({ weekId, trackId: "a" })))
  );
  vi.mocked(queries.upsertBossResults).mockImplementation(async (results: BossResultData[], resolvedAt: number) =>
    results.map((r): BossResult => ({ ...r, resolvedAt, seenAt: null }))
  );
  vi.mocked(queries.markBossResultsSeenUpTo).mockResolvedValue();

  return { queries, useBossStore, useUIStore, useToastStore, BOSS_HISTORY_ERROR };
}

function setNow(iso: string) {
  vi.setSystemTime(new Date(iso));
}

describe("bossStore.sync", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    setNow(SATURDAY_W51);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("settles the missing finished weeks in one batch, never the current week", async () => {
    const { queries, useBossStore } = await setup();

    await useBossStore.getState().sync();

    expect(queries.getDoneCellsForWeeks).toHaveBeenCalledTimes(1);
    expect(queries.getDoneCellsForWeeks).toHaveBeenCalledWith(["2026-W48", "2026-W49", "2026-W50"]);
    expect(queries.upsertBossResults).toHaveBeenCalledTimes(1);
    const written = vi.mocked(queries.upsertBossResults).mock.calls[0][0];
    expect(written.map((r) => [r.weekId, r.pct, r.tier])).toEqual([
      ["2026-W48", 80, "wounded"],
      ["2026-W49", 80, "wounded"],
      ["2026-W50", 80, "wounded"],
    ]);
    const { status, results } = useBossStore.getState();
    expect(status).toBe("ready");
    expect(Object.keys(results).sort()).toEqual(["2026-W48", "2026-W49", "2026-W50"]);
  });

  it("runs once per page load: later calls (week navigation) don't query again", async () => {
    const { queries, useBossStore } = await setup();

    await Promise.all([useBossStore.getState().sync(), useBossStore.getState().sync()]);
    await useBossStore.getState().sync();

    expect(queries.getBossResults).toHaveBeenCalledTimes(1);
    expect(queries.upsertBossResults).toHaveBeenCalledTimes(1);
  });

  it("shows the newest unseen result once and marks it (and the older ones) as seen", async () => {
    const { queries, useBossStore, useUIStore } = await setup();

    await useBossStore.getState().sync();

    const modal = useUIStore.getState().modal;
    expect(modal?.kind === "bossResult" && modal.data.weekId).toBe("2026-W50");
    expect(queries.markBossResultsSeenUpTo).toHaveBeenCalledWith("2026-W50", at(SATURDAY_W51));
    const seen = Object.values(useBossStore.getState().results).map((r) => r.seenAt);
    expect(seen).toEqual([at(SATURDAY_W51), at(SATURDAY_W51), at(SATURDAY_W51)]);

    useUIStore.getState().closeModal();
    await useBossStore.getState().sync();
    expect(useUIStore.getState().modal).toBeNull();
  });

  it("shows nothing when the newest result was already seen (on another device)", async () => {
    const { queries, useBossStore, useUIStore } = await setup();
    vi.mocked(queries.getTracksForBossHistory).mockResolvedValue([
      { id: "a", weeklyTarget: 5, createdAt: at("2026-12-09T10:00:00-05:00"), archivedAt: null }, // W50
    ]);
    vi.mocked(queries.getBossResults).mockResolvedValue([
      { weekId: "2026-W50", pct: 100, tier: "victory", doneCells: 5, totalTarget: 5, resolvedAt: 1, seenAt: 2 },
    ]);

    await useBossStore.getState().sync();

    expect(queries.getDoneCellsForWeeks).not.toHaveBeenCalled();
    expect(queries.upsertBossResults).not.toHaveBeenCalled();
    expect(useUIStore.getState().modal).toBeNull();
    expect(useBossStore.getState().results["2026-W50"].tier).toBe("victory");
  });

  it("doesn't cover a modal that is already open: waits until it closes", async () => {
    const { useBossStore, useUIStore } = await setup();
    useUIStore.getState().openAddTrackModal();

    await useBossStore.getState().sync();
    expect(useUIStore.getState().modal?.kind).toBe("addTrack");

    useUIStore.getState().closeModal();
    expect(useUIStore.getState().modal?.kind).toBe("bossResult");
  });

  it("deletes the old localStorage history once the table has replaced it", async () => {
    // Like the real Storage: the stored keys are the own enumerable properties.
    const storage: Record<string, string> = { "boss_result_2026-W50": '{"pct":40}', other: "x" };
    Object.defineProperty(storage, "removeItem", {
      value: (key: string) => delete storage[key],
      enumerable: false,
    });
    vi.stubGlobal("localStorage", storage);
    const { useBossStore } = await setup();

    await useBossStore.getState().sync();

    expect(Object.keys(storage)).toEqual(["other"]);
  });

  it("on failure (e.g. the table doesn't exist yet): logs, one toast, no retries, no modal", async () => {
    const { queries, useBossStore, useUIStore, useToastStore, BOSS_HISTORY_ERROR } = await setup();
    vi.mocked(queries.getBossResults).mockRejectedValue({
      code: "PGRST205",
      message: "Could not find the table 'public.boss_results' in the schema cache",
    });

    await expect(useBossStore.getState().sync()).resolves.toBeUndefined();
    await useBossStore.getState().sync();
    setNow("2026-12-21T09:00:00-05:00"); // a new week: still no retry after an error
    await useBossStore.getState().sync();

    expect(useBossStore.getState().status).toBe("error");
    expect(queries.getBossResults).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([BOSS_HISTORY_ERROR]);
    expect(useUIStore.getState().modal).toBeNull();
  });

  it("settles last week once the real week rolls over with the app open", async () => {
    const { queries, useBossStore, useUIStore } = await setup();
    await useBossStore.getState().sync();
    useUIStore.getState().closeModal();
    vi.mocked(queries.getBossResults).mockResolvedValue(Object.values(useBossStore.getState().results));

    setNow("2026-12-20T23:59:00-05:00"); // Sunday night: still 2026-W51
    await useBossStore.getState().sync();
    expect(queries.upsertBossResults).toHaveBeenCalledTimes(1);

    setNow("2026-12-21T00:05:00-05:00"); // Monday: 2026-W52
    await useBossStore.getState().sync();
    expect(queries.upsertBossResults).toHaveBeenCalledTimes(2);
    expect(vi.mocked(queries.upsertBossResults).mock.calls[1][0].map((r) => r.weekId)).toEqual(["2026-W51"]);
    const modal = useUIStore.getState().modal;
    expect(modal?.kind === "bossResult" && modal.data.weekId).toBe("2026-W51");
  });

  it("waits for what has to be stored before settling, and settles all the same if that fails", async () => {
    const { queries, useBossStore } = await setup();
    const { onBeforeSettling } = await import("@/app/store/bossStore");
    const order: string[] = [];
    vi.mocked(queries.getDoneCellsForWeeks).mockImplementation(async () => (order.push("count"), []));
    onBeforeSettling(async (weekIds) => {
      await Promise.resolve();
      order.push(weekIds.join());
      throw new Error("offline");
    });

    await useBossStore.getState().sync();

    expect(order).toEqual(["2026-W48,2026-W49,2026-W50", "count"]);
    expect(queries.upsertBossResults).toHaveBeenCalledTimes(1);
    expect(useBossStore.getState().status).toBe("ready");
  });
});
