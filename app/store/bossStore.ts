"use client";
import { create } from "zustand";
import type { BossResult } from "@/app/lib/types";
import { getTodayLocal } from "@/app/lib/today";
import {
  getBossHistoryStart,
  markBossResultsSeenUpTo as markSeenLocally,
  pickBossResultToShow,
  removeLegacyBossResults,
  resolveBossWeeks,
  selectWeeksToResolve,
} from "@/app/lib/bossResults";
import {
  getBossResults,
  getDoneCellsForWeeks,
  getTracksForBossHistory,
  markBossResultsSeenUpTo,
  upsertBossResults,
} from "@/app/db/queries/bossResults";
import { useUIStore } from "@/app/store/uiStore";
import { toast } from "@/app/store/toastStore";

export const BOSS_HISTORY_ERROR = "No se pudo cargar el historial del jefe semanal.";

/** idle → loading → ready | error. */
export type BossHistoryStatus = "idle" | "loading" | "ready" | "error";

interface BossState {
  /** Settled results of finished weeks (from `boss_results`), keyed by weekId. */
  results: Record<string, BossResult>;
  status: BossHistoryStatus;
  /** Today's local ISO week when the history was last synced. */
  syncedWeekId: string | null;
  /** Settles every finished week that has no result yet (rebuilt from the cells), loads
   *  the history and shows the newest unseen result once. Runs once per page load, and
   *  again only when the real week has rolled over since (the app left open over a
   *  Sunday night): calling it more often is a no-op, so it never runs on cell changes.
   *  Never rejects: a failure (the table not created yet, no connection) is logged, shown
   *  in at most one toast per page load, and the grid keeps working without the history. */
  sync: () => Promise<void>;
}

// What has to be stored before finished weeks are settled: a settled week isn't counted
// again. gymSync puts the workouts of their last days here.
let beforeSettling: ((weekIds: string[]) => Promise<void>) | null = null;

/** Runs `prepare` with the finished weeks about to be settled, and waits for it. If it
 *  fails they are settled all the same. Returns how to take it away. */
export function onBeforeSettling(prepare: (weekIds: string[]) => Promise<void>): () => void {
  beforeSettling = prepare;
  return () => {
    if (beforeSettling === prepare) beforeSettling = null;
  };
}

// The sync in flight, shared by concurrent calls.
let inFlight: Promise<void> | null = null;
// At most one error toast per page load, however many syncs fail.
let errorToastShown = false;

function byWeek(results: BossResult[]): Record<string, BossResult> {
  return Object.fromEntries(results.map((r) => [r.weekId, r]));
}

/** Reads the stored history and writes the weeks it is missing, in one batch. */
async function loadAndBackfill(todayWeekId: string): Promise<BossResult[]> {
  const [tracks, stored] = await Promise.all([
    getTracksForBossHistory(),
    getBossResults(getBossHistoryStart(todayWeekId)),
  ]);
  const missing = selectWeeksToResolve({
    todayWeekId,
    tracks,
    resolvedWeekIds: stored.map((r) => r.weekId),
  });
  if (missing.length === 0) return stored;

  await beforeSettling?.(missing).catch((err: unknown) => {
    console.error("[bossStore] Failed to prepare the weeks about to be settled:", err);
  });
  const doneCells = await getDoneCellsForWeeks(missing);
  const resolved = resolveBossWeeks(missing, tracks, doneCells, todayWeekId);
  const written = await upsertBossResults(resolved, Date.now());
  return Object.values({ ...byWeek(stored), ...byWeek(written) });
}

/** Marks the result (and the older unseen ones) as seen, here and in the table. */
async function markSeen(weekId: string): Promise<void> {
  const seenAt = Date.now();
  useBossStore.setState((s) => ({ results: markSeenLocally(s.results, weekId, seenAt) }));
  try {
    await markBossResultsSeenUpTo(weekId, seenAt);
  } catch (err) {
    // Not worth a toast: the result will just be shown once more on the next load.
    console.error(`[bossStore] Failed to mark the boss result of ${weekId} as seen:`, err);
  }
}

/** Opens the result modal, without covering another modal: if one is open, it waits
 *  until it closes. */
function showResult(result: BossResult): void {
  const open = () => {
    useUIStore.getState().openBossResultModal(result);
    void markSeen(result.weekId);
  };
  if (useUIStore.getState().modal === null) {
    open();
    return;
  }
  const unsubscribe = useUIStore.subscribe((s) => {
    if (s.modal !== null) return;
    unsubscribe();
    open();
  });
}

export const useBossStore = create<BossState>((set, get) => ({
  results: {},
  status: "idle",
  syncedWeekId: null,

  sync: () => {
    if (inFlight) return inFlight;
    const todayWeekId = getTodayLocal().weekId;
    const { status, syncedWeekId } = get();
    const weekRolledOver = status === "ready" && syncedWeekId !== todayWeekId;
    if (status !== "idle" && !weekRolledOver) return Promise.resolve();

    set({ status: "loading" });
    inFlight = (async () => {
      try {
        const results = await loadAndBackfill(todayWeekId);
        set({ results: byWeek(results), status: "ready", syncedWeekId: todayWeekId });
        // The old local-only history is ignored, and deleted once the table has replaced it.
        removeLegacyBossResults();
        const toShow = pickBossResultToShow(results, todayWeekId);
        if (toShow) showResult(toShow);
      } catch (err) {
        console.error("[bossStore] Failed to sync the weekly boss results:", err);
        set({ status: "error" });
        if (!errorToastShown) {
          errorToastShown = true;
          toast.error(BOSS_HISTORY_ERROR);
        }
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  },
}));
