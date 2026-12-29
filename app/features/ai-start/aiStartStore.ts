"use client";
import { create } from "zustand";
import type { Cell, Item, TaskAiNotes, Track } from "@/app/lib/types";

/** The task "Empezar con IA" was asked for, as it was then. */
export interface AiStartTask {
  track: Track;
  item: Item;
  /** The day it is for, "YYYY-MM-DD". */
  dateKey: string;
  /** The other tasks of that day in its track. */
  others: readonly Item[];
  /** That day of its track, as the list it was opened from knows it: where what the user
   *  leaves in the window is kept, inside the task. */
  cell: Cell;
  /** For a list that keeps its own copy of the day (the calendar's): what the task keeps
   *  from now on, so its next save carries it. Told as soon as the notes are on their way,
   *  and again with what the task kept before if they couldn't be stored (saveNotes.ts). */
  onKeep?: (itemId: string, notes: TaskAiNotes | null) => void;
}

interface AiStartState {
  /** The task whose prompt is open; null while the window is closed. */
  task: AiStartTask | null;
  start: (task: AiStartTask) => void;
  close: () => void;
}

// What had the focus when the window opened (the button of the task): it gets it back,
// so the keyboard goes on from where it was, in the list or in the window under this one.
let opener: HTMLElement | null = null;

/** The window of "Empezar con IA". One for the whole app (AiStartModal), opened from any
 *  list of tasks, also from inside another window: it shows over it. */
export const useAiStart = create<AiStartState>((set) => ({
  task: null,
  start: (task) => {
    // Without a page (a test, the server) there is nothing to give the focus back to.
    opener =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    set({ task });
  },
  close: () => {
    set({ task: null });
    if (opener?.isConnected) opener.focus();
    opener = null;
  },
}));
