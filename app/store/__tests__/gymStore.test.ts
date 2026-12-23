import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GymWeekSummary } from "@/app/lib/gymSummary";

const getUserId = vi.fn<() => Promise<string>>();
const getGymWeekSummaries = vi.fn<(since: string) => Promise<GymWeekSummary[] | null>>();
vi.mock("@/app/db/queries/_auth", () => ({ getUserId: () => getUserId() }));
vi.mock("@/app/db/queries/gymSummaries", () => ({ getGymWeekSummaries: (since: string) => getGymWeekSummaries(since) }));

import { GYM_STALE_MS, gymWindowStart, useGymStore } from "@/app/store/gymStore";

const week = (weekKey: string): GymWeekSummary => ({
  weekKey,
  goalDays: 4,
  completedDates: [weekKey],
  startedDates: [],
  volumeKg: 1000,
  volumeEstimated: false,
  streakWeeks: 1,
  records: [],
  lastCompletedAt: null,
  updatedAt: null,
});

beforeEach(() => {
  vi.restoreAllMocks();
  getUserId.mockReset().mockResolvedValue("user-1");
  getGymWeekSummaries.mockReset();
  useGymStore.setState({ weeks: [], status: "idle", expected: false, userId: null, loadedAt: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("gymWindowStart", () => {
  it("is the Monday seven weeks before this week's", () => {
    expect(gymWindowStart("2026-W51")).toBe("2026-10-26");
  });
});

describe("load", () => {
  it("keeps the rows that arrive", async () => {
    getGymWeekSummaries.mockResolvedValue([week("2026-12-07"), week("2026-12-14")]);
    await useGymStore.getState().load();
    const state = useGymStore.getState();
    expect(state.status).toBe("ready");
    expect(state.weeks.map((w) => w.weekKey)).toEqual(["2026-12-07", "2026-12-14"]);
    expect(state.expected).toBe(true);
    expect(state.userId).toBe("user-1");
    expect(state.loadedAt).not.toBeNull();
  });

  it("asks only for the last weeks", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await useGymStore.getState().load();
    expect(getGymWeekSummaries).toHaveBeenCalledTimes(1);
    expect(getGymWeekSummaries.mock.calls[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("is ready and expects nothing when no row has arrived yet", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await useGymStore.getState().load();
    expect(useGymStore.getState()).toMatchObject({ status: "ready", weeks: [], expected: false });
  });

  it("is absent when the table is not there", async () => {
    getGymWeekSummaries.mockResolvedValue(null);
    await useGymStore.getState().load();
    expect(useGymStore.getState()).toMatchObject({ status: "absent", weeks: [], expected: false });
  });

  it("is an error when the first read fails, without rejecting", async () => {
    getGymWeekSummaries.mockRejectedValue(new Error("offline"));
    await expect(useGymStore.getState().load()).resolves.toBeUndefined();
    expect(useGymStore.getState().status).toBe("error");
  });

  it("keeps what was read before when a later read fails", async () => {
    getGymWeekSummaries.mockResolvedValueOnce([week("2026-12-14")]).mockRejectedValueOnce(new Error("offline"));
    await useGymStore.getState().load();
    await useGymStore.getState().load();
    expect(useGymStore.getState()).toMatchObject({ status: "ready", expected: true });
    expect(useGymStore.getState().weeks).toHaveLength(1);
  });

  it("shares one read between concurrent calls", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await Promise.all([useGymStore.getState().load(), useGymStore.getState().load()]);
    expect(getGymWeekSummaries).toHaveBeenCalledTimes(1);
  });

  it("drops another user's rows before reading", async () => {
    getGymWeekSummaries.mockResolvedValueOnce([week("2026-12-14")]);
    await useGymStore.getState().load();
    getUserId.mockResolvedValue("user-2");
    let seenWhileReading: number | null = null;
    getGymWeekSummaries.mockImplementationOnce(async () => {
      seenWhileReading = useGymStore.getState().weeks.length;
      return [];
    });
    await useGymStore.getState().load();
    expect(seenWhileReading).toBe(0);
    expect(useGymStore.getState()).toMatchObject({ userId: "user-2", weeks: [] });
  });
});

describe("refreshIfStale", () => {
  it("reads when nothing was read yet", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await useGymStore.getState().refreshIfStale();
    expect(getGymWeekSummaries).toHaveBeenCalledTimes(1);
  });

  it("does not read again while the last read is fresh", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await useGymStore.getState().load();
    const loadedAt = useGymStore.getState().loadedAt ?? 0;
    await useGymStore.getState().refreshIfStale(loadedAt + GYM_STALE_MS - 1);
    expect(getGymWeekSummaries).toHaveBeenCalledTimes(1);
  });

  it("reads again once it is stale", async () => {
    getGymWeekSummaries.mockResolvedValue([]);
    await useGymStore.getState().load();
    const loadedAt = useGymStore.getState().loadedAt ?? 0;
    await useGymStore.getState().refreshIfStale(loadedAt + GYM_STALE_MS);
    expect(getGymWeekSummaries).toHaveBeenCalledTimes(2);
  });
});
