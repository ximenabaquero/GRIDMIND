import type { Cell, Item, Track } from "@/app/lib/types";
import { getDayIndexUTC, getWeekIdUTC } from "@/app/lib/types";
import { nanoid } from "@/app/lib/nanoid";
import { isTaskTrack, planDay, repeatsOf, weekDateKeys } from "@/app/lib/repeats";
import type { PlanDay } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { keepsFiles } from "@/app/features/task-files/fileActions";
import { taskDeleted } from "@/app/features/task-trash/trashStore";
import { getNewestCell, useGridStore } from "@/app/store/gridStore";
import { parseDateKey } from "./dateLabels";

// What the calendar's day window (DayModal) shows of a day, and what it does with its tasks.
//
// The window keeps no list of its own. It shows the cells the calendar has (useCalendarCells),
// which follow the grid store, and each change is made to the newest list of its day
// (gridStore.editTasks), as from the «Hoy» panel: it shows at once everywhere, it is stored
// through the queue of its day, and it never sends a list from before something else changed
// that day (a task put back from the trash, what "Empezar con IA" keeps in a task).

const NO_ITEMS: Item[] = [];

/** A track on a day of the calendar. */
export interface TrackDay {
  track: Track;
  /** That day of the track as the calendar shows it; an empty one for a day without a row. */
  cell: Cell;
  tasks: Item[];
}

/** Each track on the day `dateKey` ("YYYY-MM-DD"), in the order of `tracks`. `cells`: the cells
 *  the calendar shows, by id. They have to be all the ones of that day's week: a track without
 *  one has an empty day. */
export function trackDays(
  tracks: readonly Track[],
  cells: Readonly<Record<string, Cell>>,
  dateKey: string
): TrackDay[] {
  const [year, month0, date] = parseDateKey(dateKey);
  const weekId = getWeekIdUTC(year, month0, date);
  const dayIndex = getDayIndexUTC(year, month0, date);
  return tracks.map((track) => {
    const id = `${track.id}_${weekId}_${dayIndex}`;
    const cell: Cell = cells[id] ?? { id, trackId: track.id, weekId, dayIndex, status: "empty" };
    return { track, cell, tasks: cell.items ?? NO_ITEMS };
  });
}

/** Changes the list of a day from the calendar. `cell`: that day as the calendar shows it,
 *  used when the store doesn't hold it. Rejects, once the change is undone, if it couldn't be
 *  stored.
 *
 *  A day to come shows its tasks "en bucle" before they are stored (app/lib/repeats.ts), and
 *  the store may hold that day without them: one of a week the grid isn't showing that a task
 *  was moved or scanned to. The change is for the list on screen, so that day first gets what
 *  it shows. Otherwise checking such a task would change nothing, and erasing it wouldn't tell
 *  its rule to leave that day out. */
export function editShownDay(track: Track, cell: Cell, change: (items: Item[]) => Item[]): Promise<Cell> {
  const { editTasks } = useGridStore.getState();
  const held = getNewestCell(cell.id);
  if (held && isTaskTrack(track)) {
    const day: PlanDay = {
      dateKey: weekDateKeys(cell.weekId)[cell.dayIndex],
      dayIndex: cell.dayIndex,
      todayKey: getTodayLocal().dateKey,
    };
    const rules = repeatsOf(track);
    const items = held.items ?? NO_ITEMS;
    if (day.dateKey > day.todayKey && planDay(items, day, rules) !== items) {
      // The change below waits for this one, and it is the one that tells if they fail.
      editTasks(held, (list) => planDay(list, day, rules)).catch(() => {});
    }
  }
  return editTasks(cell, change);
}

/** Checks a task of the day, or unchecks it. */
export const toggleDayTask = ({ track, cell }: TrackDay, taskId: string): Promise<Cell> =>
  editShownDay(track, cell, (items) =>
    items.map((item) =>
      item.id === taskId ? { ...item, done: !item.done, completedAt: item.done ? undefined : Date.now() } : item
    )
  );

/** A new task, after the ones the day has. */
export function addDayTask({ track, cell }: TrackDay, text: string): Promise<Cell> {
  const task: Item = { id: nanoid(), text, done: false };
  return editShownDay(track, cell, (items) => [...items, task]);
}

/** Deletes a task of the day: it can be put back for a while (the trash). One that has files
 *  isn't deleted: it says to take them out first. Resolves to whether it was deleted. */
export async function removeDayTask({ track, cell, tasks }: TrackDay, taskId: string): Promise<boolean> {
  if (keepsFiles(tasks.find((task) => task.id === taskId))) return false;
  // As it was in the list it was taken from: the newest one.
  const removed: { task: Item; index: number }[] = [];
  await editShownDay(track, cell, (items) => {
    const index = items.findIndex((item) => item.id === taskId);
    if (index >= 0) removed.push({ task: items[index], index });
    return items.filter((item) => item.id !== taskId);
  });
  for (const { task, index } of removed) taskDeleted(cell, task, index);
  return removed.length > 0;
}
