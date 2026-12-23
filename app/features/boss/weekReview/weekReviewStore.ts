"use client";
import { create } from "zustand";
import { getUserId } from "@/app/db/queries/_auth";
import { getDoneDaysBetween, type DoneDay } from "@/app/db/queries/weekReview";
import { offsetWeek, type BossResultData } from "@/app/lib/types";
import { useBossStore } from "@/app/store/bossStore";
import { useGymStore } from "@/app/store/gymStore";
import { useTrackStore } from "@/app/store/trackStore";
import { getBossForWeek } from "../bosses";
import { buildWeekReviewPayload, reviewWindowStart } from "./buildReview";
import { readSavedReviews, saveReview, type SavedReviews } from "./reviewMemory";
import { requestWeekReview, WeekReviewError } from "./requestWeekReview";

// The boss's report of a finished week, asked from Claude on the user's click. The request
// lives here, not in the modal: closing the modal does not cancel an answer that is on its
// way and was paid for, and no second one can be asked meanwhile.

interface WeekReviewState {
  /** The reports of `userId` kept on this device, by week. */
  reviews: SavedReviews;
  userId: string | null;
  /** Whether the saved reports were read: before that, a report may exist unseen. */
  hydrated: boolean;
  /** The week whose report is on its way: one request at a time. */
  asking: string | null;
  /** What went wrong the last time, written for the user, and for which week. */
  error: { weekId: string; message: string } | null;
}

export const useWeekReviews = create<WeekReviewState>(() => ({
  reviews: {},
  userId: null,
  hydrated: false,
  asking: null,
  error: null,
}));

const NOT_READY_ERROR = "Tus tracks aún no han cargado. Inténtalo de nuevo en un momento.";
const DATA_ERROR = "No se pudieron leer los datos de esa semana. Revisa tu conexión e inténtalo de nuevo.";
const NO_TRACKS_ERROR = "Ninguno de tus tracks actuales participó en esa semana: no hay nada que resumir.";
const UNKNOWN_ERROR = "No se pudo preparar el informe. Inténtalo de nuevo.";

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // blocked storage: reports are still shown, just not kept
  }
}

/** Reads the reports saved on this device for whoever is signed in. Never rejects. */
export async function hydrateWeekReviews(): Promise<void> {
  try {
    const userId = await getUserId();
    const { hydrated, userId: loadedFor } = useWeekReviews.getState();
    if (hydrated && loadedFor === userId) return;
    const storage = browserStorage();
    useWeekReviews.setState({ reviews: storage ? readSavedReviews(storage, userId) : {}, userId, hydrated: true });
  } catch (err) {
    console.error("[weekReviewStore] Failed to read the saved reports:", err);
    useWeekReviews.setState({ hydrated: true });
  }
}

/** The click on "Pedir informe a Claude": asks for the report of a settled week, ONCE,
 *  and keeps it. A week that already has its report is never asked for again. Never
 *  rejects: what went wrong is left in the store, written for the user. */
export async function askForWeekReview(result: BossResultData): Promise<void> {
  const { weekId } = result;
  const { asking, reviews } = useWeekReviews.getState();
  if (asking !== null || reviews[weekId]) return;
  useWeekReviews.setState({ asking: weekId, error: null });
  try {
    const userId = await getUserId();
    const { tracks, status } = useTrackStore.getState();
    if (status !== "ready") throw new WeekReviewError(NOT_READY_ERROR);

    // The gym is an extra: without it the report is about the tracks alone.
    await useGymStore.getState().refreshIfStale();
    const gym = useGymStore.getState();
    const gymWeeks = gym.status === "ready" && gym.userId === userId ? gym.weeks : null;

    let doneDays: DoneDay[];
    try {
      doneDays = await getDoneDaysBetween(tracks.map((t) => t.id), reviewWindowStart(weekId), weekId);
    } catch (err) {
      console.error("[weekReviewStore] Failed to read the week's done days:", err);
      throw new WeekReviewError(DATA_ERROR);
    }

    const payload = buildWeekReviewPayload({
      result,
      previousPct: useBossStore.getState().results[offsetWeek(weekId, -1)]?.pct ?? null,
      bossName: getBossForWeek(weekId).name,
      tracks,
      doneDays,
      gymWeeks,
    });
    if (!payload) throw new WeekReviewError(NO_TRACKS_ERROR);

    const review = await requestWeekReview(payload);
    const storage = browserStorage();
    if (storage) saveReview(storage, userId, weekId, review);
    useWeekReviews.setState((s) => ({
      // Another user's reports, if this browser changed hands meanwhile, are not mixed in.
      reviews: s.userId === userId ? { ...s.reviews, [weekId]: review } : { [weekId]: review },
      userId,
      hydrated: true,
      asking: null,
    }));
  } catch (err) {
    if (!(err instanceof WeekReviewError)) console.error("[weekReviewStore] Unexpected failure:", err);
    const message = err instanceof WeekReviewError ? err.message : UNKNOWN_ERROR;
    useWeekReviews.setState({ asking: null, error: { weekId, message } });
  }
}
