import type { Cell, Item, TaskAiNotes } from "@/app/lib/types";
import { withAiNotes } from "@/app/lib/aiAssist";
import { repeatOf } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { useGridStore } from "@/app/store/gridStore";
import { dayNow } from "@/app/features/task-files/fileActions";

// What the user leaves in "Empezar con IA" is kept inside the task, the way its files are:
// one more write of the day's list, through the same queue as every other change of it.

export const SAVE_NOTES_ERROR = "No se pudo guardar lo que dejaste en «Empezar con IA». Revisa tu conexión.";

/** Keeps `notes` in the task `itemId` of the day `cell` (null: it keeps nothing). The day is
 *  taken as it is now, never as it was when the window opened: a save stores its whole
 *  list. Resolves to whether they were kept: not when the task has left that day meanwhile.
 *  `onWay` is called once the write is on its way, before it is stored (see notesSaveOf). */
export async function saveAiNotes(
  cell: Cell,
  itemId: string,
  notes: TaskAiNotes | null,
  onWay?: () => void
): Promise<boolean> {
  const has = (day: Cell | null) => !!day?.items?.some((item) => item.id === itemId);
  let day = await dayNow(cell);
  // A task en bucle of a day to come is only shown until the first change of its day, which
  // stores the list as it shows (app/lib/repeats.ts). This is such a change: the list the
  // window was opened from is the one to store.
  if (!has(day) && has(cell) && isOnlyShown(itemId)) day = cell;
  if (!day || !has(day)) return false;
  const saving = useGridStore.getState().editTasks(day, (items) => withAiNotes(items, itemId, notes));
  onWay?.();
  return has(await saving);
}

/** The task a window of "Empezar con IA" saves into, and the list it was opened from. */
interface NotesTarget {
  cell: Cell;
  item: Pick<Item, "id">;
  onKeep?: (itemId: string, notes: TaskAiNotes | null) => void;
}

/** What the window of `task` saves with (createNotesSaver). A list that keeps its own copy of
 *  the day (the calendar's day window) sends that copy whole with its next change, so it
 *  gets the notes (`onKeep`) as soon as they are on their way, not when they are stored: a
 *  change made there in between would send the list without them, and erase them. If they
 *  can't be stored, it gets back what the task kept `before`. Rejects when they couldn't. */
export function notesSaveOf(task: NotesTarget) {
  return async (notes: TaskAiNotes | null, before: TaskAiNotes | null): Promise<boolean> => {
    const { cell, item, onKeep } = task;
    try {
      return await saveAiNotes(cell, item.id, notes, () => onKeep?.(item.id, notes));
    } catch (err) {
      onKeep?.(item.id, before);
      throw err;
    }
  };
}

/** Whether a task can be on screen without being stored yet: one en bucle, of a day to come. */
function isOnlyShown(itemId: string): boolean {
  const given = repeatOf(itemId);
  return !!given && given.dateKey > getTodayLocal().dateKey;
}

/** How long after the last change the notes are saved, while the window is open. */
export const SAVE_DELAY = 800;

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Saves the notes of a window by itself: a while after the last change, and at once when
 *  the window closes (`flush`). `save` gets them as they are to be kept, and what the task
 *  kept before them; `kept` is what the task keeps when the window opens, as JSON, so
 *  opening and closing it writes nothing.
 *  One save at a time: a change made while one is on its way is saved right after it. */
export function createNotesSaver(
  save: (notes: TaskAiNotes | null, before: TaskAiNotes | null) => Promise<boolean>,
  kept: string,
  onState: (state: SaveState) => void = () => {},
  delay: number = SAVE_DELAY
) {
  let stored = kept;
  let wanted = kept;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;

  const run = async (): Promise<void> => {
    while (wanted !== stored) {
      const text = wanted;
      onState("saving");
      try {
        const done = await save(JSON.parse(text) as TaskAiNotes | null, JSON.parse(stored) as TaskAiNotes | null);
        stored = text;
        onState(done ? "saved" : "idle");
      } catch (err) {
        console.error("[aiStart] The notes of a task weren't saved:", err);
        onState("error");
        // Kept as wanted: the next change, or closing the window, tries again.
        return;
      }
    }
  };
  const start = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };

  return {
    /** `text`: the notes as they are now, as JSON. */
    schedule(text: string): void {
      wanted = text;
      clearTimeout(timer);
      timer = undefined;
      if (wanted !== stored) timer = setTimeout(() => void start(), delay);
    },
    /** Saves now whatever is waiting. */
    flush(): Promise<void> {
      return wanted === stored && !running ? Promise.resolve() : start();
    },
  };
}
