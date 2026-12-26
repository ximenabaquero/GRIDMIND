"use client";
import type { Cell, Track } from "@/app/lib/types";
import type { CellRef } from "@/app/db/queries/cells";
import { getUserId } from "@/app/db/queries/_auth";
import { isTrackInBossWeek } from "@/app/lib/bossResults";
import { gymTracksOf, trainedDays, type TrainedDay } from "@/app/lib/gymTrack";
import { planDay, repeatsOf, weekDateKeys } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { onBeforeSettling } from "@/app/store/bossStore";
import { getNewestCell, useGridStore } from "@/app/store/gridStore";
import { useGymStore } from "@/app/store/gymStore";
import { toast } from "@/app/store/toastStore";
import { useTrackStore } from "@/app/store/trackStore";
import { markedText } from "./gymCardText";

// A workout completed in the gym tracker marks its day in the gym's track. Which track
// and which days is decided in app/lib/gymTrack.ts; here it is only stored.
//
// Only a day nobody has touched is marked, that is, one without a row in the database
// (completeUntouchedDays). So nothing the user did is ever undone:
//  · A day with tasks stays as its tasks say (app/lib/cellStatus.ts).
//  · A day the user unmarked keeps its row, empty: it isn't marked again.
//  · Running this twice, or in two tabs or devices at once, changes nothing.
// And the other way round: a workout erased later in the gym tracker doesn't unmark its
// day, because by then nobody can tell who marked it.
//
// Weeks: this one, and the finished ones just before their boss is settled, so a workout
// of Sunday night counts although GridMind is opened on Monday. A settled week is closed.

/** For how long the toast of a marked day offers "Deshacer". */
const UNDO_MS = 8000;

export const GYM_UNDO_ERROR = "No se pudo desmarcar el día. Revisa tu conexión e inténtalo de nuevo.";

/** The days that already were asked for: each one is stored at most once per page load. */
const asked = new Set<string>();

type DayToMark = CellRef & { completedAt: number };

/** The trained days of a track that may be marked. */
function daysToMark(track: Track, days: readonly TrainedDay[], todayKey: string): DayToMark[] {
  return days.flatMap(({ dateKey, weekId, dayIndex, completedAt }) => {
    const id = `${track.id}_${weekId}_${dayIndex}`;
    // Tasks "en bucle" are on their way to that day: it is done when they are.
    const hasTasks = planDay([], { dateKey, dayIndex, todayKey }, repeatsOf(track)).length > 0;
    if (asked.has(id) || getNewestCell(id) || hasTasks || !isTrackInBossWeek(track, weekId)) return [];
    return [{ id, trackId: track.id, weekId, dayIndex, completedAt: completedAt ?? Date.now() }];
  });
}

function tellMarked(track: Track, cells: readonly Cell[], todayKey: string): void {
  if (cells.length === 0) return;
  const undo = () =>
    Promise.all(cells.map((cell) => useGridStore.getState().unmarkCell(cell.trackId, cell.dayIndex, { cell }))).catch(
      (err: unknown) => {
        console.error("[gymSync] Failed to unmark a day:", err);
        toast.error(GYM_UNDO_ERROR);
      }
    );
  const dateKeys = cells.map((cell) => weekDateKeys(cell.weekId)[cell.dayIndex]);
  toast.success(markedText(track.name, dateKeys, todayKey), {
    duration: UNDO_MS,
    action: { label: "Deshacer", run: () => void undo() },
  });
}

/** Marks the trained days of `weekIds` that nobody has touched, from the workouts already
 *  read. Rejects if they can't be stored: they are asked for again the next time. */
export async function markTrainedDays(weekIds: readonly string[]): Promise<void> {
  const gym = useGymStore.getState();
  const { tracks, status } = useTrackStore.getState();
  if (gym.status !== "ready" || status !== "ready") return;
  const todayKey = getTodayLocal().dateKey;
  const trained = trainedDays(gym.weeks, weekIds, todayKey);
  const followers = gymTracksOf(tracks);
  const days = followers.flatMap((track) => daysToMark(track, trained, todayKey));
  if (days.length === 0) return;

  for (const day of days) asked.add(day.id);
  try {
    // The workouts of another account, read before this one signed in, mark nothing.
    if ((await getUserId()) !== gym.userId) {
      for (const day of days) asked.delete(day.id);
      return;
    }
    const added = await useGridStore.getState().completeUntouchedDays(days);
    for (const track of followers) tellMarked(track, added.filter((cell) => cell.trackId === track.id), todayKey);
  } catch (err) {
    for (const day of days) asked.delete(day.id);
    throw err;
  }
}

/** Resolves when the tracks have been read, or couldn't be. */
function tracksSettled(): Promise<void> {
  const isSettled = () => ["ready", "error"].includes(useTrackStore.getState().status);
  if (isSettled()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useTrackStore.subscribe(() => {
      if (!isSettled()) return;
      stop();
      resolve();
    });
  });
}

/** Marks the days from now on: when the workouts are read, when the week or the tracks
 *  load or change, and before the boss of a finished week is settled. Returns how to stop. */
export function startGymSync(): () => void {
  const sync = () => {
    const { weekId, loading } = useGridStore.getState();
    const thisWeek = getTodayLocal().weekId;
    // This week is on its way to the grid, which will tell which days have a row.
    if (weekId === thisWeek && loading) return;
    markTrainedDays([thisWeek]).catch((err: unknown) => {
      // No toast: nobody asked for it, and it is tried again (onReturn).
      console.error("[gymSync] Failed to mark the trained days:", err);
    });
  };

  const stopSettling = onBeforeSettling(async (weekIds) => {
    // Read again: the page may be open since before the last workouts of that week.
    await Promise.all([useGymStore.getState().load(), tracksSettled()]);
    await markTrainedDays(weekIds);
  });
  const stopGym = useGymStore.subscribe((state, prev) => {
    if (state.weeks !== prev.weeks) sync();
  });
  const stopTracks = useTrackStore.subscribe((state, prev) => {
    if (state.tracks !== prev.tracks || state.status !== prev.status) sync();
  });
  const stopGrid = useGridStore.subscribe((state, prev) => {
    if (state.loading !== prev.loading) sync();
  });
  const onReturn = () => {
    if (document.visibilityState === "visible") sync();
  };
  const inBrowser = typeof document !== "undefined";
  if (inBrowser) {
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onReturn);
  }

  sync();
  return () => {
    stopSettling();
    stopGym();
    stopTracks();
    stopGrid();
    if (inBrowser) {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onReturn);
    }
  };
}

/** For tests. */
export function resetGymSync(): void {
  asked.clear();
}
