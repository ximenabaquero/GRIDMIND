import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DoneDay } from "@/app/db/queries/weekReview";
import type { WeekReview, WeekReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";
import type { BossResultData, Track } from "@/app/lib/types";

const getUserId = vi.fn<() => Promise<string>>();
const getDoneDaysBetween = vi.fn<(ids: string[], since: string, until: string) => Promise<DoneDay[]>>();
const requestWeekReview = vi.fn<(payload: WeekReviewPayload) => Promise<WeekReview>>();
const refreshIfStale = vi.fn<() => Promise<void>>();

vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/app/db/queries/_auth", () => ({ getUserId: () => getUserId() }));
vi.mock("@/app/db/queries/weekReview", () => ({
  getDoneDaysBetween: (ids: string[], since: string, until: string) => getDoneDaysBetween(ids, since, until),
}));
vi.mock("@/app/features/boss/weekReview/requestWeekReview", () => {
  class WeekReviewError extends Error {
    name = "WeekReviewError";
  }
  return { WeekReviewError, requestWeekReview: (payload: WeekReviewPayload) => requestWeekReview(payload) };
});

import { REVIEWS_KEY } from "@/app/features/boss/weekReview/reviewMemory";
import { WeekReviewError } from "@/app/features/boss/weekReview/requestWeekReview";
import { askForWeekReview, hydrateWeekReviews, useWeekReviews } from "@/app/features/boss/weekReview/weekReviewStore";
import { useBossStore } from "@/app/store/bossStore";
import { useGymStore } from "@/app/store/gymStore";
import { useTrackStore } from "@/app/store/trackStore";

const WEEK = "2026-W51";
const result: BossResultData = { weekId: WEEK, pct: 75, doneCells: 6, totalTarget: 8, tier: "wounded" };
const review: WeekReview = { good: "Guitar 4 de 4.", slipped: "Lectura 2 de 4.", next: "Lee tras el desayuno.", bossLine: "Casi me alcanzas." };
const guitar = { id: "guitar", name: "Guitar", weeklyTarget: 4, createdAt: 0 } as Track;

function fakeLocalStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}
let storage: ReturnType<typeof fakeLocalStorage>;

beforeEach(() => {
  storage = fakeLocalStorage();
  vi.stubGlobal("localStorage", storage);
  getUserId.mockReset().mockResolvedValue("user-1");
  getDoneDaysBetween.mockReset().mockResolvedValue([{ trackId: "guitar", weekId: WEEK, dayIndex: 0 }]);
  requestWeekReview.mockReset().mockResolvedValue(review);
  refreshIfStale.mockReset().mockResolvedValue(undefined);
  useWeekReviews.setState({ reviews: {}, userId: null, hydrated: false, asking: null, error: null });
  useTrackStore.setState({ tracks: [guitar], status: "ready" });
  useBossStore.setState({ results: {}, status: "ready" });
  useGymStore.setState({ weeks: [], status: "absent", userId: "user-1", loadedAt: 1, refreshIfStale });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("hydrateWeekReviews", () => {
  it("reads the reports this device kept for the signed-in user", async () => {
    storage.setItem(REVIEWS_KEY, JSON.stringify({ "user-1": { [WEEK]: review }, "user-2": { "2026-W50": review } }));
    await hydrateWeekReviews();
    expect(useWeekReviews.getState()).toMatchObject({ hydrated: true, userId: "user-1", reviews: { [WEEK]: review } });
  });

  it("ends hydrated even when the session cannot be read", async () => {
    getUserId.mockRejectedValue(new Error("offline"));
    await hydrateWeekReviews();
    expect(useWeekReviews.getState()).toMatchObject({ hydrated: true, reviews: {} });
  });

  it("reads again for another user", async () => {
    storage.setItem(REVIEWS_KEY, JSON.stringify({ "user-1": { [WEEK]: review } }));
    await hydrateWeekReviews();
    getUserId.mockResolvedValue("user-2");
    await hydrateWeekReviews();
    expect(useWeekReviews.getState()).toMatchObject({ userId: "user-2", reviews: {} });
  });
});

describe("askForWeekReview", () => {
  it("asks once, shows the report and keeps it on the device", async () => {
    await askForWeekReview(result);
    expect(requestWeekReview).toHaveBeenCalledTimes(1);
    expect(useWeekReviews.getState()).toMatchObject({ reviews: { [WEEK]: review }, asking: null, error: null });
    expect(JSON.parse(storage.getItem(REVIEWS_KEY) ?? "{}")).toEqual({ "user-1": { [WEEK]: review } });
  });

  it("sends the week's numbers and names, read for the weeks a streak needs", async () => {
    useBossStore.setState({ results: { "2026-W50": { weekId: "2026-W50", pct: 100, doneCells: 8, totalTarget: 8, tier: "victory", resolvedAt: 1, seenAt: 1 } } });
    await askForWeekReview(result);
    expect(getDoneDaysBetween).toHaveBeenCalledWith(["guitar"], "2026-W40", WEEK);
    const sent = requestWeekReview.mock.calls[0][0];
    expect(sent).toMatchObject({ weekId: WEEK, pct: 75, tier: "wounded", previousPct: 100, gym: null });
    expect(sent.tracks).toEqual([{ name: "Guitar", target: 4, days: [true, false, false, false, false, false, false], streak: 0 }]);
    expect(sent.boss).not.toBe("");
  });

  it("adds the gym when its rows are this user's", async () => {
    useGymStore.setState({
      status: "ready",
      userId: "user-1",
      weeks: [{ weekKey: "2026-12-14", goalDays: 4, completedDates: ["2026-12-14"], startedDates: [], volumeKg: 900, volumeEstimated: false, streakWeeks: 1, records: [], lastCompletedAt: null, updatedAt: null }],
    });
    await askForWeekReview(result);
    expect(refreshIfStale).toHaveBeenCalled();
    expect(requestWeekReview.mock.calls[0][0].gym).toMatchObject({ goalDays: 4, completedDays: 1, volumeKg: 900 });
  });

  it("leaves the gym out when its rows belong to someone else", async () => {
    useGymStore.setState({ status: "ready", userId: "user-2", weeks: [{ weekKey: "2026-12-14", goalDays: 4, completedDates: [], startedDates: [], volumeKg: 0, volumeEstimated: false, streakWeeks: 0, records: [], lastCompletedAt: null, updatedAt: null }] });
    await askForWeekReview(result);
    expect(requestWeekReview.mock.calls[0][0].gym).toBeNull();
  });

  it("never asks again for a week that has its report", async () => {
    await askForWeekReview(result);
    await askForWeekReview(result);
    expect(requestWeekReview).toHaveBeenCalledTimes(1);
  });

  it("lets only one request be on its way", async () => {
    let arrive: (value: WeekReview) => void = () => {};
    requestWeekReview.mockImplementation(() => new Promise<WeekReview>((resolve) => { arrive = resolve; }));
    const first = askForWeekReview(result);
    await vi.waitFor(() => expect(requestWeekReview).toHaveBeenCalledTimes(1));
    expect(useWeekReviews.getState().asking).toBe(WEEK);
    await askForWeekReview({ ...result, weekId: "2026-W50" });
    await askForWeekReview(result);
    expect(requestWeekReview).toHaveBeenCalledTimes(1);
    arrive(review);
    await first;
    expect(useWeekReviews.getState()).toMatchObject({ asking: null, reviews: { [WEEK]: review } });
  });

  it("leaves the server's message for the user and saves nothing when it fails", async () => {
    requestWeekReview.mockRejectedValue(new WeekReviewError("Claude no está disponible en este momento."));
    await askForWeekReview(result);
    expect(useWeekReviews.getState()).toMatchObject({ asking: null, reviews: {}, error: { weekId: WEEK, message: "Claude no está disponible en este momento." } });
    expect(storage.getItem(REVIEWS_KEY)).toBeNull();
  });

  it("can be asked again after a failure", async () => {
    requestWeekReview.mockRejectedValueOnce(new WeekReviewError("Falló.")).mockResolvedValueOnce(review);
    await askForWeekReview(result);
    await askForWeekReview(result);
    expect(requestWeekReview).toHaveBeenCalledTimes(2);
    expect(useWeekReviews.getState()).toMatchObject({ error: null, reviews: { [WEEK]: review } });
  });

  it("asks Claude nothing when the week's days cannot be read", async () => {
    getDoneDaysBetween.mockRejectedValue(new Error("offline"));
    await askForWeekReview(result);
    expect(requestWeekReview).not.toHaveBeenCalled();
    expect(useWeekReviews.getState().error?.message).toContain("No se pudieron leer los datos de esa semana");
  });

  it("asks Claude nothing while the tracks have not loaded", async () => {
    useTrackStore.setState({ tracks: [], status: "loading" });
    await askForWeekReview(result);
    expect(requestWeekReview).not.toHaveBeenCalled();
    expect(useWeekReviews.getState().error?.message).toContain("aún no han cargado");
  });

  it("asks Claude nothing when no current track took part in that week", async () => {
    useTrackStore.setState({ tracks: [{ ...guitar, createdAt: Date.UTC(2027, 0, 15) }], status: "ready" });
    await askForWeekReview(result);
    expect(requestWeekReview).not.toHaveBeenCalled();
    expect(useWeekReviews.getState().error?.message).toContain("no hay nada que resumir");
  });

  it("still shows the report when the device cannot keep it", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } });
    await askForWeekReview(result);
    expect(useWeekReviews.getState().reviews[WEEK]).toEqual(review);
  });

  it("gives a plain message for a failure nobody expected", async () => {
    requestWeekReview.mockRejectedValue(new TypeError("boom"));
    await askForWeekReview(result);
    expect(useWeekReviews.getState().error?.message).toBe("No se pudo preparar el informe. Inténtalo de nuevo.");
  });
});
