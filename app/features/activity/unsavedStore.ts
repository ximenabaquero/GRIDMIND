"use client";
import { create } from "zustand";
import type { ReflectionDraft } from "./activityLogic";

/** A task that couldn't be saved. */
export interface UnsavedTask {
  id: string;
  text: string;
}

interface UnsavedState {
  /** By cell id. */
  tasks: Readonly<Record<string, readonly UnsavedTask[]>>;
  notes: Readonly<Record<string, ReflectionDraft>>;
  keepTasks: (cellId: string, tasks: readonly UnsavedTask[]) => void;
  dropTask: (cellId: string, taskId: string) => void;
  /** null: it is saved now. */
  keepNote: (cellId: string, note: ReflectionDraft | null) => void;
}

/** What the user typed in a task day and couldn't be saved. It lives outside the modal
 *  (in memory) because the failure may come once it is closed: opening the day again
 *  offers it back. */
export const useUnsavedStore = create<UnsavedState>((set) => ({
  tasks: {},
  notes: {},
  keepTasks: (cellId, tasks) =>
    set((s) => {
      const kept = s.tasks[cellId] ?? [];
      const added = tasks.filter((task) => !kept.some((k) => k.id === task.id));
      return added.length > 0 ? { tasks: { ...s.tasks, [cellId]: [...kept, ...added] } } : s;
    }),
  dropTask: (cellId, taskId) =>
    set((s) => ({
      tasks: { ...s.tasks, [cellId]: (s.tasks[cellId] ?? []).filter((task) => task.id !== taskId) },
    })),
  keepNote: (cellId, note) =>
    set((s) => {
      const notes = { ...s.notes };
      if (note) notes[cellId] = note;
      else delete notes[cellId];
      return { notes };
    }),
}));
