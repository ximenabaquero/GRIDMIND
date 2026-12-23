"use client";
import type { Cell, Track } from "@/app/lib/types";
import type { PlanDay } from "@/app/lib/repeats";
import { isWeekBefore } from "@/app/lib/types";
import { getCellsForWeek } from "@/app/db/queries/cells";
import { followRules, isTaskTrack, planDay, planWeek, projectCells, repeatsOf, weekDateKeys } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { cellsSettled, getNewestCell, getUnsavedCells, useGridStore } from "@/app/store/gridStore";
import { useTrackStore } from "@/app/store/trackStore";

// Keeps the days in step with the tasks "en bucle" of the tracks. What a day should have
// is decided in app/lib/repeats.ts (planDay); here it is only applied:
//  · the days that have arrived are stored (storeArrivedDays),
//  · the days to come of the week on screen are shown (projectDisplayedWeek).
// Both can run any number of times: a day that already is as planned is left alone.

/** The cells as projectDisplayedWeek left them: their tasks "en bucle" are on screen and
 *  nowhere else. Saving a cell puts another object in the store, so it stops being one. */
const shownOnly = new WeakSet<Cell>();

/** Shows the days to come of the displayed week as the rules leave them. Nothing is
 *  stored: a day is, with the first change the user makes to it, which starts from the
 *  cell shown here. A day with changes on their way is left as it is. */
export function projectDisplayedWeek(): void {
  const { tracks, status } = useTrackStore.getState();
  const grid = useGridStore.getState();
  if (status !== "ready" || grid.loadedWeekId !== grid.weekId) return;
  const today = getTodayLocal();
  if (isWeekBefore(grid.weekId, today.weekId)) return;
  const cells = projectCells(grid.cells, tracks, [grid.weekId], today.dateKey, (id) => id in grid.savingCells);
  if (cells === grid.cells) return;
  for (const [id, cell] of Object.entries(cells)) if (cell !== grid.cells[id]) shownOnly.add(cell);
  useGridStore.setState({ cells });
}

/** Stores the tasks "en bucle" of today and of the earlier days of this week, and takes
 *  from today the unchecked ones of rules that are gone.
 *
 *  The cells of this week come from the grid when it shows that week. Otherwise they are
 *  read, but only if some track has rules, or with `always` (a rule has just changed, and
 *  it may have been the last one). With `always`, the days to come that are already stored
 *  follow the rules too (tidyDaysToCome).
 *
 *  Rejects if the cells can't be read. A day that can't be stored is logged, and the
 *  answer is false: whoever asked tries again later (startRepeatSync). */
export async function storeArrivedDays(always = false): Promise<boolean> {
  if (useTrackStore.getState().status !== "ready") return true;
  const today = getTodayLocal();
  const grid = useGridStore.getState();

  let cells: Readonly<Record<string, Cell>>;
  /** This week as it is stored, when it had to be read. */
  let rows: Cell[] | null = null;
  if (grid.loadedWeekId === today.weekId) {
    cells = grid.cells;
  } else {
    // On its way to the grid: it is planned when it gets there.
    if (grid.weekId === today.weekId && grid.loading) return true;
    if (!always && !useTrackStore.getState().tracks.some((track) => repeatsOf(track).length > 0)) return true;
    // Once the changes on their way are stored, what is read is the newest.
    await cellsSettled();
    rows = await getCellsForWeek(today.weekId);
    const unsaved = getUnsavedCells(rows, new Set([today.weekId]));
    cells = Object.fromEntries([...rows, ...unsaved].map((cell) => [cell.id, cell]));
  }

  const { tracks } = useTrackStore.getState();
  const { editTasks } = useGridStore.getState();
  const hasArrived = (day: PlanDay) => day.dateKey <= today.dateKey;
  const arrived = planWeek(tracks, today.weekId, cells, today.dateKey, hasArrived);
  // A day that was shown while it was still to come is as planned, but only on screen.
  const dateKeys = weekDateKeys(today.weekId);
  for (const cell of Object.values(cells)) {
    if (!shownOnly.has(cell) || cell.weekId !== today.weekId || arrived.some((other) => other.cell.id === cell.id)) continue;
    const day: PlanDay = { dateKey: dateKeys[cell.dayIndex], dayIndex: cell.dayIndex, todayKey: today.dateKey };
    const track = tracks.find((candidate) => candidate.id === cell.trackId);
    if (hasArrived(day) && track && isTaskTrack(track)) arrived.push({ cell, day, rules: repeatsOf(track), items: cell.items ?? [] });
  }
  let stored = true;
  await Promise.all(
    arrived.map(async ({ cell, day, rules }) => {
      // Planned again from the newest list: another call may have stored it meanwhile.
      const newest = getNewestCell(cell.id) ?? cell;
      const current = newest.items ?? [];
      if (planDay(current, day, rules) === current && !shownOnly.has(newest)) return;
      try {
        await editTasks(newest, (items) => planDay(items, day, rules));
      } catch (err) {
        console.error(`[repeatSync] Failed to store the repeated tasks of ${cell.id}:`, err);
        stored = false;
      }
    })
  );
  if (always && !(await tidyDaysToCome(rows))) stored = false;
  return stored;
}

/** The days to come that are already stored (the user changed something in them) follow a
 *  rule that has just changed: left as they were, the task of a rule stopped today would
 *  still be in them, and pending once its day passed without the app being opened.
 *
 *  Of this week and of the week on screen, read as they are stored: what the grid shows of
 *  a day to come may be only shown. A later week nobody is looking at is put right the day
 *  each of its days arrives. `thisWeek`: this week's rows, if they were just read. Resolves
 *  to whether every one was stored. */
async function tidyDaysToCome(thisWeek: Cell[] | null): Promise<boolean> {
  const today = getTodayLocal();
  const { loadedWeekId } = useGridStore.getState();
  const weekIds = new Set([today.weekId]);
  if (loadedWeekId && !isWeekBefore(loadedWeekId, today.weekId)) weekIds.add(loadedWeekId);

  await cellsSettled();
  let stored = true;
  for (const weekId of weekIds) {
    // The days to come of the rows just read are as they were: only arrived days were stored since.
    const rows = weekId === today.weekId && thisWeek ? thisWeek : await getCellsForWeek(weekId);
    const dateKeys = weekDateKeys(weekId);
    const { tracks } = useTrackStore.getState();
    await Promise.all(
      rows.map(async (row) => {
        const day: PlanDay = { dateKey: dateKeys[row.dayIndex], dayIndex: row.dayIndex, todayKey: today.dateKey };
        const track = tracks.find((candidate) => candidate.id === row.trackId);
        if (day.dateKey <= today.dateKey || !track || !isTaskTrack(track)) return;
        const rules = repeatsOf(track);
        const current = row.items ?? [];
        if (followRules(current, day, rules) === current) return;
        try {
          // From the newest list, which on screen already is as the rules leave it.
          await useGridStore.getState().editTasks(row, (items) => followRules(items, day, rules));
        } catch (err) {
          console.error(`[repeatSync] Failed to store ${row.id} without the repeated tasks it no longer has:`, err);
          stored = false;
        }
      })
    );
  }
  return stored;
}

function rulesChanged(before: readonly Track[], after: readonly Track[]): boolean {
  const rulesOf = (tracks: readonly Track[], id: string) => tracks.find((track) => track.id === id)?.config.repeats;
  return (
    after.some((track) => track.config.repeats !== rulesOf(before, track.id)) ||
    before.some((track) => track.config.repeats && !after.some((other) => other.id === track.id))
  );
}

/** Keeps the days in step from now on: when a week loads, when the tracks or their rules
 *  change, and when the day does. Returns how to stop. */
export function startRepeatSync(): () => void {
  let syncedDay = "";
  // What couldn't be stored (no connection when the laptop wakes up) is tried again the
  // next time the app is looked at, or the connection is back: not in a loop.
  let owed: "nothing" | "days" | "all" = "nothing";
  const sync = (always = false) => {
    const all = always || owed === "all";
    owed = "nothing";
    syncedDay = getTodayLocal().dateKey;
    projectDisplayedWeek();
    const retryLater = () => {
      syncedDay = "";
      if (owed !== "all") owed = all ? "all" : "days";
    };
    storeArrivedDays(all).then(
      (stored) => {
        if (!stored) retryLater();
      },
      (err: unknown) => {
        console.error("[repeatSync] Failed to read this week for its repeated tasks:", err);
        retryLater();
      }
    );
  };

  const stopGrid = useGridStore.subscribe((state, prev) => {
    if (state.loadedWeekId && state.loadedWeekId !== prev.loadedWeekId) sync();
    // A day that was being saved while the week was projected: now it can be.
    else if (state.savingCells !== prev.savingCells && Object.keys(state.savingCells).length === 0)
      projectDisplayedWeek();
  });
  const stopTracks = useTrackStore.subscribe((state, prev) => {
    if (state.tracks !== prev.tracks || state.status !== prev.status) sync(rulesChanged(prev.tracks, state.tracks));
  });
  // The app may stay open past midnight: a new day has its own tasks.
  const onReturn = () => {
    if (document.visibilityState === "visible" && getTodayLocal().dateKey !== syncedDay) sync();
  };
  const inBrowser = typeof document !== "undefined";
  if (inBrowser) {
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
  }

  sync();
  return () => {
    stopGrid();
    stopTracks();
    if (inBrowser) {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
    }
  };
}
