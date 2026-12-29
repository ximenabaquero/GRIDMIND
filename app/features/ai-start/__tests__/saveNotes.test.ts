import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Item, TaskAiNotes } from "@/app/lib/types";
import { instanceId } from "@/app/lib/repeats";

const { editTasks, dayNow } = vi.hoisted(() => ({ editTasks: vi.fn(), dayNow: vi.fn() }));
vi.mock("@/app/store/gridStore", () => ({ useGridStore: { getState: () => ({ editTasks }) } }));
vi.mock("@/app/features/task-files/fileActions", () => ({ dayNow }));

import { SAVE_DELAY, createNotesSaver, notesSaveOf, saveAiNotes, type SaveState } from "@/app/features/ai-start/saveNotes";

const cell: Cell = {
  id: "uni_2026-W51_2",
  trackId: "uni",
  weekId: "2026-W51",
  dayIndex: 2,
  status: "in-progress",
  items: [
    { id: "1", text: "Parcial física", done: false },
    { id: "2", text: "Resumen clase", done: true },
  ],
};

beforeEach(() => {
  editTasks.mockReset();
  dayNow.mockReset();
  // The store's own: the day with its list changed.
  editTasks.mockImplementation(async (day: Cell, change: (items: Item[]) => Item[]) => ({
    ...day,
    items: change(day.items ?? []),
  }));
  dayNow.mockImplementation(async (day: Cell) => day);
});

describe("saveAiNotes: what a task keeps of its «Empezar con IA»", () => {
  it("goes inside the task, with one write of its day's list", async () => {
    await expect(saveAiNotes(cell, "1", { outcome: "Un borrador", minutes: 30 })).resolves.toBe(true);
    expect(editTasks).toHaveBeenCalledTimes(1);
    const [day, change] = editTasks.mock.calls[0];
    expect(day).toBe(cell);
    expect(change(cell.items)).toEqual([
      { id: "1", text: "Parcial física", done: false, ai: { outcome: "Un borrador", minutes: 30 } },
      cell.items![1],
    ]);
  });

  it("is written over the day as it is now, not as the window found it", async () => {
    const newer: Cell = { ...cell, items: [...cell.items!, { id: "3", text: "Añadida después", done: false }] };
    dayNow.mockResolvedValue(newer);
    await expect(saveAiNotes(cell, "1", { minutes: 15 })).resolves.toBe(true);
    expect(editTasks.mock.calls[0][0]).toBe(newer);
    // The task added meanwhile is still there.
    expect(editTasks.mock.calls[0][1](newer.items).map((item: Item) => item.id)).toEqual(["1", "2", "3"]);
  });

  it("nothing to keep takes the notes off the task", async () => {
    const withNotes: Cell = { ...cell, items: [{ ...cell.items![0], ai: { minutes: 15 } }, cell.items![1]] };
    dayNow.mockResolvedValue(withNotes);
    await expect(saveAiNotes(cell, "1", null)).resolves.toBe(true);
    expect(editTasks.mock.calls[0][1](withNotes.items)).toEqual(cell.items);
  });

  it("writes nothing when the task has left that day, or the day can't be read", async () => {
    dayNow.mockResolvedValue({ ...cell, items: [cell.items![1]] });
    await expect(saveAiNotes(cell, "1", { minutes: 15 })).resolves.toBe(false);
    dayNow.mockResolvedValue(null);
    await expect(saveAiNotes(cell, "1", { minutes: 15 })).resolves.toBe(false);
    expect(editTasks).not.toHaveBeenCalled();
  });

  describe("a task en bucle of a day to come, which is on screen before it is stored", () => {
    // Saturday 19 of December 2026; the task is for Monday 21.
    const looped = instanceId("abc123", "2026-12-21");
    const shown: Cell = {
      id: "uni_2026-W52_0",
      trackId: "uni",
      weekId: "2026-W52",
      dayIndex: 0,
      status: "empty",
      items: [{ id: looped, text: "Repasar apuntes", done: false }],
    };
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("is stored with its day, as the list shows it: this is the day's first change", async () => {
      dayNow.mockResolvedValue(null);
      await expect(saveAiNotes(shown, looped, { minutes: 15 })).resolves.toBe(true);
      const [day, change] = editTasks.mock.calls[0];
      expect(day).toBe(shown);
      expect(change(shown.items)).toEqual([{ id: looped, text: "Repasar apuntes", done: false, ai: { minutes: 15 } }]);
    });

    it("also when its day is stored with other tasks, and not with it yet", async () => {
      const stored: Cell = { ...shown, items: [{ id: "9", text: "Otra", done: false }] };
      const onScreen: Cell = { ...shown, items: [...stored.items!, ...shown.items!] };
      dayNow.mockResolvedValue(stored);
      await expect(saveAiNotes(onScreen, looped, { minutes: 15 })).resolves.toBe(true);
      expect(editTasks.mock.calls[0][0]).toBe(onScreen);
    });

    it("one of today or of a day gone by that left its day was taken away: it is not put back", async () => {
      for (const dateKey of ["2026-12-19", "2026-12-16"]) {
        const id = instanceId("abc123", dateKey);
        dayNow.mockResolvedValue({ ...cell, items: [] });
        await expect(saveAiNotes({ ...cell, items: [{ id, text: "Repasar apuntes", done: false }] }, id, { minutes: 15 })).resolves.toBe(false);
      }
      expect(editTasks).not.toHaveBeenCalled();
    });

    it("nor a task the user wrote that is no longer in a day to come", async () => {
      dayNow.mockResolvedValue({ ...shown, items: [] });
      await expect(saveAiNotes({ ...shown, items: [{ id: "7", text: "Escrita a mano", done: false }] }, "7", { minutes: 15 })).resolves.toBe(false);
      expect(editTasks).not.toHaveBeenCalled();
    });
  });

  it("a write that fails is the caller's to know", async () => {
    editTasks.mockRejectedValue(new Error("sin conexión"));
    await expect(saveAiNotes(cell, "1", { minutes: 15 })).rejects.toThrow("sin conexión");
  });

  it("says when the write is on its way, before it is stored", async () => {
    let store: (day: Cell) => void = () => {};
    editTasks.mockImplementation(() => new Promise<Cell>((resolve) => (store = resolve)));
    const onWay = vi.fn();
    const saving = saveAiNotes(cell, "1", { minutes: 15 }, onWay);
    await vi.waitFor(() => expect(editTasks).toHaveBeenCalledTimes(1));
    // Still to be stored, and already told.
    expect(onWay).toHaveBeenCalledTimes(1);
    store({ ...cell });
    await expect(saving).resolves.toBe(true);
    expect(onWay).toHaveBeenCalledTimes(1);
  });

  it("says nothing of a write that never left", async () => {
    const onWay = vi.fn();
    dayNow.mockResolvedValue({ ...cell, items: [cell.items![1]] });
    await expect(saveAiNotes(cell, "1", { minutes: 15 }, onWay)).resolves.toBe(false);
    dayNow.mockRejectedValue(new Error("sin conexión"));
    await expect(saveAiNotes(cell, "1", { minutes: 15 }, onWay)).rejects.toThrow("sin conexión");
    expect(onWay).not.toHaveBeenCalled();
  });
});

// The calendar's day window keeps its own copy of the day and sends it whole with every
// change: it has to hold the notes from the moment they are on their way, or a change made
// there before they are stored would send the list without them.
describe("notesSaveOf: the list a window was opened from", () => {
  const BEFORE: TaskAiNotes = { minutes: 5 };
  const NOW: TaskAiNotes = { minutes: 30, outcome: "Un borrador" };

  it("gets the notes as soon as they are on their way, not when they are stored", async () => {
    let store: (day: Cell) => void = () => {};
    editTasks.mockImplementation(() => new Promise<Cell>((resolve) => (store = resolve)));
    const onKeep = vi.fn();
    const saving = notesSaveOf({ cell, item: cell.items![0], onKeep })(NOW, BEFORE);
    await vi.waitFor(() => expect(onKeep).toHaveBeenCalledTimes(1));
    expect(onKeep).toHaveBeenCalledWith("1", NOW);
    store({ ...cell });
    await expect(saving).resolves.toBe(true);
    expect(onKeep).toHaveBeenCalledTimes(1);
  });

  it("gets back what the task kept before when they can't be stored", async () => {
    editTasks.mockRejectedValue(new Error("sin conexión"));
    const onKeep = vi.fn();
    await expect(notesSaveOf({ cell, item: cell.items![0], onKeep })(NOW, BEFORE)).rejects.toThrow("sin conexión");
    expect(onKeep.mock.calls).toEqual([
      ["1", NOW],
      ["1", BEFORE],
    ]);
  });

  it("is told nothing when the task has left its day: nothing was written", async () => {
    dayNow.mockResolvedValue({ ...cell, items: [cell.items![1]] });
    const onKeep = vi.fn();
    await expect(notesSaveOf({ cell, item: cell.items![0], onKeep })(NOW, BEFORE)).resolves.toBe(false);
    expect(onKeep).not.toHaveBeenCalled();
  });

  it("a list that reads the day from the app needs none of it", async () => {
    await expect(notesSaveOf({ cell, item: cell.items![0] })(NOW, BEFORE)).resolves.toBe(true);
    editTasks.mockRejectedValue(new Error("sin conexión"));
    await expect(notesSaveOf({ cell, item: cell.items![0] })(NOW, BEFORE)).rejects.toThrow("sin conexión");
  });
});

describe("createNotesSaver: saving by itself while the window is open", () => {
  const json = (notes: TaskAiNotes | null) => JSON.stringify(notes);
  const KEPT = json(null);
  let saved: (TaskAiNotes | null)[];
  let states: SaveState[];
  type Save = (notes: TaskAiNotes | null, before: TaskAiNotes | null) => Promise<boolean>;
  let save: ReturnType<typeof vi.fn<Save>>;
  const saver = (kept = KEPT) => createNotesSaver(save, kept, (state) => states.push(state));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
    saved = [];
    states = [];
    save = vi.fn<Save>(async (notes) => {
      saved.push(notes);
      return true;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("opening and closing the window writes nothing", async () => {
    const notes = saver(json({ minutes: 15 }));
    notes.schedule(json({ minutes: 15 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 3);
    await notes.flush();
    expect(save).not.toHaveBeenCalled();
    expect(states).toEqual([]);
  });

  it("a change is saved a while after it, once", async () => {
    const notes = saver();
    notes.schedule(json({ minutes: 15 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([{ minutes: 15 }]);
    expect(states).toEqual(["saving", "saved"]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 3);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("while the user keeps typing it waits, and saves the last of it", async () => {
    const notes = saver();
    for (const outcome of ["U", "Un", "Un borrador"]) {
      notes.schedule(json({ outcome }));
      await vi.advanceTimersByTimeAsync(SAVE_DELAY - 100);
    }
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(saved).toEqual([{ outcome: "Un borrador" }]);
  });

  it("a change taken back before it was saved writes nothing", async () => {
    const notes = saver();
    notes.schedule(json({ minutes: 15 }));
    notes.schedule(KEPT);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(save).not.toHaveBeenCalled();
  });

  it("closing the window saves at once what was waiting", async () => {
    const notes = saver();
    notes.schedule(json({ approach: "plan" }));
    await notes.flush();
    expect(saved).toEqual([{ approach: "plan" }]);
    // And the pause that was running saves nothing more.
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("clearing everything saves that the task keeps nothing", async () => {
    const notes = saver(json({ minutes: 15 }));
    notes.schedule(KEPT);
    await notes.flush();
    expect(saved).toEqual([null]);
  });

  it("one save at a time: a change made during one is saved right after it", async () => {
    let release: (done: boolean) => void = () => {};
    let running = 0;
    let most = 0;
    save.mockImplementation(async (notes) => {
      most = Math.max(most, ++running);
      saved.push(notes);
      if (saved.length === 1) await new Promise<boolean>((resolve) => (release = resolve));
      running--;
      return true;
    });
    const notes = saver();
    notes.schedule(json({ minutes: 5 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    notes.schedule(json({ minutes: 30 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    // The first one hasn't come back: the second waits for it.
    expect(saved).toEqual([{ minutes: 5 }]);
    release(true);
    await notes.flush();
    expect(saved).toEqual([{ minutes: 5 }, { minutes: 30 }]);
    expect(most).toBe(1);
  });

  it("a save that fails says so, and the next change or closing the window tries again", async () => {
    save.mockRejectedValueOnce(new Error("sin conexión"));
    const notes = saver();
    notes.schedule(json({ minutes: 15 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    expect(states).toEqual(["saving", "error"]);
    expect(saved).toEqual([]);
    await notes.flush();
    expect(saved).toEqual([{ minutes: 15 }]);
    expect(states).toEqual(["saving", "error", "saving", "saved"]);
  });

  it("each save is told what the task kept before it: the last that was stored", async () => {
    save.mockRejectedValueOnce(new Error("sin conexión"));
    const notes = saver(json({ minutes: 5 }));
    // The one that fails changes nothing of what the task keeps.
    notes.schedule(json({ minutes: 15 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    notes.schedule(json({ minutes: 30 }));
    await notes.flush();
    notes.schedule(json(null));
    await notes.flush();
    expect(save.mock.calls).toEqual([
      [{ minutes: 15 }, { minutes: 5 }],
      [{ minutes: 30 }, { minutes: 5 }],
      [null, { minutes: 30 }],
    ]);
  });

  it("a task that is no longer in its day isn't said to be saved, nor tried again", async () => {
    save.mockResolvedValue(false);
    const notes = saver();
    notes.schedule(json({ minutes: 15 }));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    expect(states).toEqual(["saving", "idle"]);
    await notes.flush();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 2);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
