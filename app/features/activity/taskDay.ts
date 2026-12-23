import type { Cell, Item, Track, TrackConfig } from "@/app/lib/types";
import { isFutureDay } from "@/app/lib/today";
import { nanoid } from "@/app/lib/nanoid";
import { repeatOf } from "@/app/lib/repeats";
import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { keepsFiles } from "@/app/features/task-files/fileActions";
import { taskDeleted } from "@/app/features/task-trash/trashStore";
import { CellNotSavedError } from "@/app/store/cellWrites";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { describeTaskDay, editReflection, isSameReflection, type ReflectionDraft } from "./activityLogic";
import { useUnsavedStore } from "./unsavedStore";

/** Everything the activity modal can do with a day of a task track. Each action shows at
 *  once and is stored on its own, also if the modal closes meanwhile, and none of them
 *  checks a task: that is only toggleTask, with the one the user tapped.
 *  They resolve to whether the change was stored and never reject: a failure is told with
 *  a toast, and what the user had typed is kept in unsavedStore.
 *  `cell`: the day as last seen. */
export function taskDayActions(track: Track, config: TrackConfig, cell: Cell) {
  const { editTasks, markDayDone, unmarkCell, saveReflection } = useGridStore.getState();
  const { keepTasks, keepNote } = useUnsavedStore.getState();

  const stored = async (save: Promise<Cell>): Promise<boolean> => {
    try {
      await save;
      return true;
    } catch (err: unknown) {
      console.error("[ActivityModal] Failed to save the day", err);
      if (err instanceof CellNotSavedError) keepTasks(cell.id, lostTasks(err));
      toast.error(
        `No se guardaron los últimos cambios de ${track.name} (${DAY_NAMES[cell.dayIndex]}). Revisa tu conexión e inténtalo de nuevo.`
      );
      return false;
    }
  };
  const editTask = (id: string, change: (item: Item) => Item) =>
    stored(editTasks(cell, (items) => items.map((item) => (item.id === id ? change(item) : item))));

  return {
    addTask: (text: string) => stored(editTasks(cell, (items) => [...items, { id: nanoid(), text, done: false }])),
    toggleTask: (id: string) =>
      editTask(id, (item) => ({ ...item, done: !item.done, completedAt: item.done ? undefined : Date.now() })),
    renameTask: (id: string, text: string) => editTask(id, (item) => ({ ...item, text })),
    /** A task that has files isn't deleted: it says to take them out first. A deleted one
     *  can be put back for a while (the trash). */
    removeTask: async (id: string) => {
      const newest = useGridStore.getState().cells[cell.id] ?? cell;
      const index = newest.items?.findIndex((item) => item.id === id) ?? -1;
      const task = newest.items?.[index];
      if (keepsFiles(task)) return false;
      const ok = await stored(editTasks(cell, (items) => items.filter((item) => item.id !== id)));
      if (ok && task) taskDeleted(cell, task, index);
      return ok;
    },

    /** "Marcar día como hecho": only a day without tasks, and not a future one. */
    markDone: async () => {
      const newest = useGridStore.getState().cells[cell.id] ?? cell;
      if (!describeTaskDay(config, newest, isFutureDay(cell)).canMark) return false;
      return stored(markDayDone(cell));
    },
    /** "Desmarcar día". The note isn't about being done: it stays. */
    unmark: () => stored(unmarkCell(track.id, cell.dayIndex, { cell })),

    /** Stores the note as typed, if it changed. It never changes the status. */
    saveNote: async (note: ReflectionDraft) => {
      const current = (useGridStore.getState().cells[cell.id] ?? cell).reflection;
      const reflection = editReflection(config, current, note);
      const ok = isSameReflection(current, reflection) || (await stored(saveReflection(cell, reflection)));
      keepNote(cell.id, ok ? null : note);
      return ok;
    },
  };
}

export type TaskDayActions = ReturnType<typeof taskDayActions>;

/** The tasks that were on screen and are not in the list it went back to. */
function lostTasks({ shown, stored }: CellNotSavedError) {
  // Not the ones "en bucle": their rule gives them back, and one typed again would be a second one.
  return (shown.items ?? [])
    .filter((item) => !repeatOf(item.id) && !stored.items?.some((s) => s.id === item.id))
    .map(({ id, text }) => ({ id, text }));
}
