"use client";
import { create } from "zustand";
import type { Cell, Track } from "@/app/lib/types";
import { normalizeTrackConfig } from "@/app/features/activity/activityLogic";
import { taskDayActions } from "@/app/features/activity/taskDay";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { dateKeyOf, taskKey } from "./panelTasks";
import type { PanelTask } from "./panelTasks";
import { movedTasksMessage } from "./suggestions";
import type { RescheduleSuggestion } from "./suggestions";

// What the panel does with a task, and what it shares with the grid while a task goes
// from one to the other. Nothing is saved here: checking, editing, deleting and adding
// are the actions of the activity modal (taskDay.ts), and moving is gridStore.moveTask.
// So a change shows at once in the panel and in the grid, is stored through the same
// queue of its day, and a failure is undone and told with a toast, as anywhere else.

interface TaskMovesState {
  /** The task being dragged out of the panel, if any: the grid shows where it can go. */
  dragged: PanelTask | null;
  /** The day it is over, in the row of its track of the displayed week. */
  overDay: number | null;
  /** Tasks on their way to another day, by taskKey: the panel stops listing them. */
  moving: Readonly<Record<string, true>>;
  /** The suggestion whose tasks are being taken to their new day, one by one, if any. */
  rescheduling: RescheduleSuggestion | null;
  startDrag: (task: PanelTask) => void;
  /** null: it left the day it was over. */
  dragOver: (dayIndex: number | null) => void;
  /** Dropped, or let go anywhere else. */
  endDrag: () => void;
}

export const useTaskMoves = create<TaskMovesState>((set) => ({
  dragged: null,
  overDay: null,
  moving: {},
  rescheduling: null,
  startDrag: (dragged) => set({ dragged, overDay: null }),
  dragOver: (overDay) => set({ overDay }),
  endDrag: () => set({ dragged: null, overDay: null }),
}));

/** The actions of a day of a track, as the activity modal has them. `cell`: the day as
 *  last seen. */
const dayActions = (track: Track, cell: Cell) => taskDayActions(track, normalizeTrackConfig(track.config), cell);

/** They all resolve to whether the change was stored. */
export const addTask = (track: Track, day: Cell, text: string) => dayActions(track, day).addTask(text);
/** Checks it or unchecks it: with that, its day may become done, or stop being it. */
export const toggleTask = ({ track, cell, item }: PanelTask) => dayActions(track, cell).toggleTask(item.id);
export const renameTask = ({ track, cell, item }: PanelTask, text: string) =>
  dayActions(track, cell).renameTask(item.id, text);
export const removeTask = ({ track, cell, item }: PanelTask) => dayActions(track, cell).removeTask(item.id);

/** Takes a task to another day of its track (gridStore.moveTask). It leaves its list of
 *  the panel at once: the store only takes it out of its day once the other one has it
 *  stored. `to`: that other day as last seen, if whoever asks knows it.
 *  Resolves to whether it was moved. */
export async function moveTask(task: PanelTask, toDate: string, to?: Cell): Promise<boolean> {
  const key = taskKey(task.cell.id, task.item.id);
  useTaskMoves.setState((s) => ({ moving: { ...s.moving, [key]: true } }));
  try {
    return await useGridStore
      .getState()
      .moveTask(task.track.id, task.dateKey, toDate, task.item.id, { from: task.cell, to });
  } finally {
    useTaskMoves.setState((s) => {
      const moving = { ...s.moving };
      delete moving[key];
      return { moving };
    });
  }
}

/** Takes the pending tasks of a track to the day suggested for them (suggestions.ts), one
 *  after another: each one is a moveTask, with its own undo and its own toast if it
 *  fails, and the first that can't be moved stops the rest, which stay where they were.
 *  They all leave their list at once, so none is changed while it waits for its turn.
 *  One suggestion at a time: while one is on its way, asking again does nothing.
 *  `to`: that day as last seen. Resolves to how many tasks were moved. */
export async function rescheduleTasks(suggestion: RescheduleSuggestion, todayKey: string, to?: Cell): Promise<number> {
  if (useTaskMoves.getState().rescheduling) return 0;
  const keys = suggestion.tasks.map((task) => taskKey(task.cell.id, task.item.id));
  useTaskMoves.setState((s) => {
    const moving = { ...s.moving };
    for (const key of keys) moving[key] = true;
    return { rescheduling: suggestion, moving };
  });
  let moved = 0;
  try {
    for (const task of suggestion.tasks) {
      // Only the first one needs the day as it was seen: the next ones find it in the
      // store, with the tasks that arrived before them.
      if (!(await moveTask(task, suggestion.toDate, moved === 0 ? to : undefined))) break;
      moved++;
    }
  } finally {
    // The ones that didn't go are listed again.
    useTaskMoves.setState((s) => {
      const moving = { ...s.moving };
      for (const key of keys) delete moving[key];
      return { rescheduling: null, moving };
    });
  }
  if (moved === suggestion.tasks.length) toast.success(movedTasksMessage(suggestion, todayKey));
  return moved;
}

/** The task being dragged was dropped on a day of the displayed week, in the row of
 *  `trackId`: it goes there, if it is of that track. */
export async function dropDraggedTask(trackId: string, weekId: string, dayIndex: number): Promise<boolean> {
  const { dragged, endDrag } = useTaskMoves.getState();
  // The browser doesn't always tell the dragged element that the drag ended.
  endDrag();
  if (!dragged || dragged.track.id !== trackId) return false;
  return moveTask(dragged, dateKeyOf({ weekId, dayIndex }));
}

interface PanelMemoryState {
  /** The track chosen for the last task added from the panel. */
  trackId: string | null;
  /** Whether the panel is unfolded, where it folds (below `lg`). */
  open: boolean;
}

/** What the panel remembers for as long as the page is open, also while it isn't on
 *  screen (the calendar view). */
export const usePanelMemory = create<PanelMemoryState>(() => ({ trackId: null, open: false }));
