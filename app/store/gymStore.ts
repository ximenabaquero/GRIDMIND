"use client";
import { create } from "zustand";
import { getUserId } from "@/app/db/queries/_auth";
import { getGymWeekSummaries } from "@/app/db/queries/gymSummaries";
import { GYM_SUMMARY_WEEKS, gymWeekKey, shiftDateKey, type GymWeekSummary } from "@/app/lib/gymSummary";
import { getTodayLocal } from "@/app/lib/today";

// What the gym tracker has written for this account, as last read. GridMind never keeps
// a copy of its own: this is gone with the page, and every load replaces it whole (an old
// week can still change over there).

/** idle → loading → ready | absent | error.
 *  absent: the table is not in this project, so the gym tracker is not connected.
 *  error: the first read failed. A later one that fails leaves what was read before. */
export type GymStatus = "idle" | "loading" | "ready" | "absent" | "error";

/** A read older than this is repeated when the user comes back to the page: the gym
 *  tracker writes while GridMind sits open in another tab or in the background. */
export const GYM_STALE_MS = 5 * 60_000;

/** Remembers, on this device, that the gym had data the last time: the card then holds its
 *  place while it loads, instead of pushing the grid down when it appears. Only a flag:
 *  none of the gym's numbers are kept. */
const GYM_SEEN_KEY = "gridmind-gym-seen";

function readSeen(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(GYM_SEEN_KEY) === "1";
  } catch {
    return false; // blocked storage: the card just appears when its data does
  }
}

function writeSeen(seen: boolean): void {
  try {
    if (seen) localStorage.setItem(GYM_SEEN_KEY, "1");
    else localStorage.removeItem(GYM_SEEN_KEY);
  } catch {
    // Nothing to do: see readSeen.
  }
}

interface GymState {
  /** The rows of the last weeks, oldest first. */
  weeks: GymWeekSummary[];
  status: GymStatus;
  /** Whether rows are expected: there were some the last time this device read them. */
  expected: boolean;
  /** Whose rows these are. */
  userId: string | null;
  /** When the last read ended well (ms). */
  loadedAt: number | null;
  /** Reads the last weeks again. Never rejects, and shows no toast: the gym is an extra,
   *  and the card says by itself when it has nothing. Concurrent calls share one read. */
  load: () => Promise<void>;
  /** load(), only when the last read is older than GYM_STALE_MS. */
  refreshIfStale: (now?: number) => Promise<void>;
}

// The read in flight, shared by concurrent calls.
let inFlight: Promise<void> | null = null;

/** The first week the card reads, as a `week_key`. */
export function gymWindowStart(todayWeekId: string): string {
  return shiftDateKey(gymWeekKey(todayWeekId), -7 * (GYM_SUMMARY_WEEKS - 1));
}

export const useGymStore = create<GymState>((set, get) => ({
  weeks: [],
  status: "idle",
  expected: readSeen(),
  userId: null,
  loadedAt: null,

  load: () => {
    if (inFlight) return inFlight;
    if (get().status === "idle" || get().status === "error") set({ status: "loading" });
    inFlight = (async () => {
      try {
        const userId = await getUserId();
        // Someone else's rows are never shown while theirs load.
        if (get().userId !== null && get().userId !== userId) set({ weeks: [], status: "loading", loadedAt: null });
        const weeks = await getGymWeekSummaries(gymWindowStart(getTodayLocal().weekId));
        const expected = weeks !== null && weeks.length > 0;
        writeSeen(expected);
        set(
          weeks === null
            ? { weeks: [], status: "absent", expected, userId, loadedAt: Date.now() }
            : { weeks, status: "ready", expected, userId, loadedAt: Date.now() }
        );
      } catch (err) {
        console.error("[gymStore] Failed to read the gym summaries:", err);
        // What was read before stays: old numbers with their date beat an empty card.
        if (get().status !== "ready") set({ status: "error" });
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  },

  refreshIfStale: (now = Date.now()) => {
    const { loadedAt, status } = get();
    if (status === "loading") return Promise.resolve();
    if (loadedAt !== null && now - loadedAt < GYM_STALE_MS) return Promise.resolve();
    return get().load();
  },
}));
