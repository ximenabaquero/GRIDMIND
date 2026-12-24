import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Cell, Item, Reflection, Track } from "@/app/lib/types";
import type { CellRef } from "@/app/db/queries/cells";

// What the activity modal does with a task day, down to the database: a map of rows with
// the same rules as the real writes (the columns left out of an upsert keep their value).
// `hold` leaves the writes waiting for `answer()`.
const db = vi.hoisted(() => {
  const waiting: (() => void)[] = [];
  return {
    rows: new Map<string, Record<string, unknown>>(),
    writes: [] as { kind: string; id: string; items?: { text: string }[] }[],
    fail: false,
    hold: false,
    waiting,
  };
});

vi.mock("@/app/db/queries/cells", () => {
  const save = async (kind: string, ref: CellRef, fields: Record<string, unknown>) => {
    db.writes.push({ kind, id: ref.id, items: fields.items as { text: string }[] | undefined });
    if (db.hold) await new Promise<void>((resolve) => db.waiting.push(resolve));
    if (db.fail) throw new Error("offline");
    const row: Record<string, unknown> = { status: "empty", ...db.rows.get(ref.id) };
    Object.assign(row, { id: ref.id, trackId: ref.trackId, weekId: ref.weekId, dayIndex: ref.dayIndex });
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) row[key] = value ?? undefined;
    db.rows.set(ref.id, row);
    return { ...row };
  };
  return {
    getCellsForWeek: vi.fn(async (weekId: string) => [...db.rows.values()].filter((row) => row.weekId === weekId)),
    ghostifyWeek: vi.fn(),
    ghostifyAllPastWeeks: vi.fn(async () => {}),
    upsertCellFields: vi.fn((ref: CellRef, fields: Record<string, unknown>) => save("upsert", ref, fields)),
    saveCellItems: vi.fn((ref: CellRef, items: Item[], status: string | null) =>
      save("items", ref, { items, status: status ?? undefined, completedAt: status === "done" ? 1 : null })
    ),
    saveCellReflection: vi.fn((ref: CellRef, reflection: Reflection | null) => save("reflection", ref, { reflection })),
  };
});
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/app/store/bossStore", () => ({ useBossStore: { getState: () => ({ sync: () => {} }) } }));

import { ActivityModal } from "@/app/features/activity/ActivityModal";
import { normalizeTrackConfig } from "@/app/features/activity/activityLogic";
import { taskDayActions } from "@/app/features/activity/taskDay";
import { useUnsavedStore } from "@/app/features/activity/unsavedStore";
import { resetTaskTrash, useTaskTrash } from "@/app/features/task-trash/trashStore";
import { BOSS_HIT_MS, resetBossHits, useBossHits } from "@/app/store/bossHitStore";
import { useGridStore } from "@/app/store/gridStore";
import { useToastStore } from "@/app/store/toastStore";
import { useTrackStore } from "@/app/store/trackStore";

const WEEK = "2026-W51";
const SATURDAY = 5; // today: 2026-12-19
const SUNDAY = 6;
const gym: Track = {
  id: "gym",
  name: "Gym",
  color: "#10B981",
  icon: "💪",
  weeklyTarget: 5,
  config: { kind: "task-based", reflectionLevel: "optional", reflectionFields: { hasNotes: true, hasRating: true } },
  createdAt: 0,
  order: 0,
};
const strict: Track = { ...gym, id: "ingles", config: { ...gym.config, taskMode: { mustHaveItems: true } } };
const guitar: Track = {
  ...gym,
  id: "guitar",
  config: { kind: "session-based", reflectionLevel: "optional", reflectionFields: { hasNotes: true } },
};

const item = (text: string, done = false): Item => ({ id: text, text, done });
function dayOf(fields: Partial<Cell> = {}, track = gym): Cell {
  const cell: Cell = { trackId: track.id, weekId: WEEK, dayIndex: SATURDAY, status: "empty", id: "", ...fields };
  return { ...cell, id: `${cell.trackId}_${cell.weekId}_${cell.dayIndex}` };
}
/** A day already stored, and on screen. */
function seed(fields: Partial<Cell> = {}, track = gym): Cell {
  const cell = dayOf(fields, track);
  db.rows.set(cell.id, { ...cell });
  useGridStore.setState({ weekId: cell.weekId, cells: { [cell.id]: cell }, loading: false, loadError: null });
  return cell;
}
const actionsOf = (cell: Cell, track = gym) => taskDayActions(track, normalizeTrackConfig(track.config), cell);
const shown = (cell: Cell) => useGridStore.getState().cells[cell.id];
const stored = (cell: Cell) => db.rows.get(cell.id) as unknown as Cell;
const texts = (cell: Cell | undefined) => cell?.items?.map((i) => (i.done ? `[${i.text}]` : i.text));
const toasts = () => useToastStore.getState().toasts.map((t) => t.message);
const tick = () => vi.advanceTimersByTimeAsync(0);
/** Lets the write in flight end. */
async function answer() {
  db.waiting.shift()?.();
  await tick();
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-19T11:00:00-05:00") });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(db, { fail: false, hold: false });
  db.rows.clear();
  db.writes.length = 0;
  db.waiting.length = 0;
  useTrackStore.setState({ tracks: [gym, strict, guitar] });
  useGridStore.setState({ weekId: WEEK, cells: {}, savingCells: {}, loading: false, loadError: null });
  useUnsavedStore.setState({ tasks: {}, notes: {} });
  useToastStore.setState({ toasts: [] });
  resetTaskTrash();
  resetBossHits();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the list is stored with each action, and the status is always its own", () => {
  it("adding unchecked tasks stores them at once and leaves the day in progress, never done", async () => {
    const cell = dayOf();
    const day = actionsOf(cell);
    expect(await day.addTask("a")).toBe(true);
    expect(stored(cell)).toMatchObject({ status: "in-progress" });
    await day.addTask("b");
    expect(texts(stored(cell))).toEqual(["a", "b"]);
    expect(stored(cell).status).toBe("in-progress");
    expect(shown(cell)).toEqual(stored(cell));
  });

  it("checking all of them completes the day; unchecking one or adding another reopens it", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b")] });
    const day = actionsOf(cell);
    await day.toggleTask("a");
    expect(stored(cell).status).toBe("in-progress");
    await day.toggleTask("b");
    expect(stored(cell).status).toBe("done");
    await day.toggleTask("a");
    expect(texts(stored(cell))).toEqual(["a", "[b]"]);
    expect(stored(cell).status).toBe("in-progress");
    await day.toggleTask("a");
    expect(stored(cell).status).toBe("done");
    await day.addTask("c");
    expect(texts(stored(cell))).toEqual(["[a]", "[b]", "c"]);
    expect(stored(cell)).toMatchObject({ status: "in-progress", completedAt: undefined });
  });

  it("deleting them all empties the day", async () => {
    const cell = seed({ status: "done", completedAt: 1, items: [item("a", true), item("b", true)] });
    const day = actionsOf(cell);
    await day.removeTask("a");
    expect(stored(cell).status).toBe("done"); // the one left is checked
    await day.removeTask("b");
    expect(stored(cell)).toMatchObject({ status: "empty", items: [], completedAt: undefined });
  });

  it("a deleted task waits in the trash, with its place, and the toast offers to undo it", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b", true), item("c")] });
    expect(await actionsOf(cell).removeTask("b")).toBe(true);
    expect(texts(stored(cell))).toEqual(["a", "c"]);
    const [deleted] = useTaskTrash.getState().entries;
    expect(deleted).toMatchObject({ trackId: "gym", weekId: WEEK, dayIndex: SATURDAY, index: 1, item: item("b", true) });
    const [shownToast] = useToastStore.getState().toasts;
    expect(shownToast.message).toBe("Borraste «b».");
    expect(shownToast.action?.label).toBe("Deshacer");

    shownToast.action!.run();
    await tick();
    expect(texts(stored(cell))).toEqual(["a", "[b]", "c"]);
    expect(shown(cell)).toEqual(stored(cell));
    expect(useTaskTrash.getState().entries).toEqual([]);
  });

  it("one that couldn't be deleted is still in its day, not in the trash", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b")] });
    db.fail = true;
    expect(await actionsOf(cell).removeTask("a")).toBe(false);
    expect(texts(shown(cell))).toEqual(["a", "b"]);
    expect(useTaskTrash.getState().entries).toEqual([]);
    expect(toasts().some((message) => message.startsWith("Borraste"))).toBe(false);
  });

  it("one with files isn't deleted, so it never reaches the trash", async () => {
    const withFile: Item = {
      ...item("a"),
      files: [{ id: "f", name: "informe.pdf", size: 1, type: "application/pdf", key: "u/0f8fad5b-d9cb-469f-a165-70867728950e/c3d2e1f0-a9b8-4c7d-8e6f-5a4b3c2d1e01/informe.pdf", at: 1 }],
    };
    const cell = seed({ status: "in-progress", items: [withFile] });
    expect(await actionsOf(cell).removeTask("a")).toBe(false);
    expect(db.writes).toEqual([]);
    expect(useTaskTrash.getState().entries).toEqual([]);
    expect(toasts()).toEqual(["«a» tiene 1 archivo. Quítalo antes de borrar la tarea."]);
  });

  it("editing a text keeps the rest of the list", async () => {
    const cell = seed({ status: "in-progress", items: [item("a", true), item("b")] });
    await actionsOf(cell).renameTask("b", "B2");
    expect(texts(stored(cell))).toEqual(["[a]", "B2"]);
  });

  it("a future day takes tasks to plan it and stays in progress", async () => {
    const cell = dayOf({ dayIndex: SUNDAY });
    await actionsOf(cell).addTask("a");
    expect(stored(cell)).toMatchObject({ status: "in-progress", dayIndex: SUNDAY });
  });
});

describe("the weekly boss feels what gets done", () => {
  const blows = () => useBossHits.getState();

  it("a task done is a blow, the one that completes the day a harder one, and each one passes", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b")] });
    const day = actionsOf(cell);
    await day.toggleTask("a");
    expect(blows()).toEqual({ count: 1, kind: "task" });
    await vi.advanceTimersByTimeAsync(BOSS_HIT_MS);
    expect(blows()).toEqual({ count: 1, kind: null });
    await day.toggleTask("b");
    expect(stored(cell).status).toBe("done");
    expect(blows()).toEqual({ count: 2, kind: "day" });
    await vi.advanceTimersByTimeAsync(BOSS_HIT_MS);
    expect(blows()).toEqual({ count: 2, kind: null });
  });

  it("adding, renaming, unchecking or deleting a task does nothing to it", async () => {
    const cell = seed({ status: "in-progress", items: [item("a", true), item("b"), item("c")] });
    const day = actionsOf(cell);
    await day.addTask("d");
    await day.renameTask("b", "be");
    await day.toggleTask("a");
    await day.removeTask("c");
    expect(texts(stored(cell))).toEqual(["a", "be", "d"]);
    expect(blows()).toEqual({ count: 0, kind: null });
  });

  it("marking a day without tasks as done is the hard blow; unmarking it, none", async () => {
    const cell = dayOf();
    const day = actionsOf(cell);
    expect(await day.markDone()).toBe(true);
    expect(blows()).toEqual({ count: 1, kind: "day" });
    await day.unmark();
    expect(blows().count).toBe(1);
  });

  it("a day of another week takes no HP from this week's boss: it is only a blow", async () => {
    const cell = seed({ id: "gym_2026-W50_2", weekId: "2026-W50", dayIndex: 2, status: "in-progress", items: [item("a")] });
    await actionsOf(cell).toggleTask("a");
    expect(stored(cell).status).toBe("done");
    expect(blows()).toEqual({ count: 1, kind: "task" });
  });

  it("nor a day of a track that is out of this week's fight", async () => {
    const late = { ...gym, id: "tarde", createdAt: new Date("2027-01-10T00:00:00-05:00").getTime() };
    useTrackStore.setState({ tracks: [gym, late] });
    const cell = seed({ status: "in-progress", items: [item("a")] }, late);
    await actionsOf(cell, late).toggleTask("a");
    expect(blows()).toEqual({ count: 1, kind: "task" });
  });

  it("a blow is felt at once, even if the save then fails", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b")] });
    db.fail = true;
    expect(await actionsOf(cell).toggleTask("a")).toBe(false);
    expect(blows().count).toBe(1);
    expect(texts(shown(cell))).toEqual(["a", "b"]);
  });
});

describe("a slow or failing network", () => {
  it("five tasks in a row are stored once, in order, without waiting for each other", async () => {
    db.hold = true;
    const cell = dayOf();
    const day = actionsOf(cell);
    const saves = ["a", "b", "c", "d", "e"].map((text) => day.addTask(text));
    expect(texts(shown(cell))).toEqual(["a", "b", "c", "d", "e"]);
    expect(useGridStore.getState().savingCells).toEqual({ [cell.id]: true });
    await answer();
    await answer();
    expect(await Promise.all(saves)).toEqual([true, true, true, true, true]);
    expect(texts(stored(cell))).toEqual(["a", "b", "c", "d", "e"]);
    expect(db.writes.map((w) => w.items?.length)).toEqual([1, 5]);
    expect(useGridStore.getState().savingCells).toEqual({});
  });

  it("a failure goes back to what was stored, says so once and keeps what was typed", async () => {
    db.fail = true;
    const cell = seed({ status: "done", completedAt: 1, items: [item("a", true)] });
    const day = actionsOf(cell);
    const saves = [day.addTask("b"), day.addTask("c"), day.toggleTask("a")];
    expect(texts(shown(cell))).toEqual(["a", "b", "c"]);
    expect(await Promise.all(saves)).toEqual([false, false, false]);
    expect(shown(cell)).toEqual(cell);
    expect(toasts()).toEqual([
      "No se guardaron los últimos cambios de Gym (sábado). Revisa tu conexión e inténtalo de nuevo.",
    ]);
    expect(useUnsavedStore.getState().tasks[cell.id].map((t) => t.text)).toEqual(["b", "c"]);
  });

  it("a task deleted before the failure doesn't come back", async () => {
    Object.assign(db, { fail: true, hold: true });
    const cell = dayOf();
    const day = actionsOf(cell);
    const saves = [day.addTask("a"), day.addTask("b")];
    saves.push(day.removeTask(shown(cell).items![0].id));
    await answer();
    await answer();
    await Promise.all(saves);
    expect(useUnsavedStore.getState().tasks[cell.id].map((t) => t.text)).toEqual(["b"]);
  });

  it("closing the modal and leaving the week doesn't lose the save nor move it to another week", async () => {
    db.hold = true;
    const cell = seed({ status: "in-progress", items: [item("a")] });
    const saves = [actionsOf(cell).toggleTask("a"), actionsOf(cell).addTask("b")];
    useGridStore.getState().nextWeek();
    await tick();
    await answer();
    await answer();
    await Promise.all(saves);
    expect(useGridStore.getState().weekId).toBe("2026-W52");
    expect([...db.rows.keys()]).toEqual([cell.id]);
    expect(texts(stored(cell))).toEqual(["[a]", "b"]);
  });

  it("coming back to the week before the save ends shows the change, not the old row", async () => {
    db.hold = true;
    const cell = seed({ status: "in-progress", items: [item("a")] });
    const save = actionsOf(cell).addTask("b");
    useGridStore.getState().nextWeek();
    useGridStore.getState().prevWeek();
    await tick();
    expect(useGridStore.getState()).toMatchObject({ weekId: WEEK, loading: false });
    expect(texts(stored(cell))).toEqual(["a"]);
    expect(texts(shown(cell))).toEqual(["a", "b"]);
    // Another change from there goes on top of it.
    const next = useGridStore.getState().saveTasks("gym", SATURDAY, [...shown(cell).items!, item("c")]);
    await answer();
    await answer();
    await Promise.all([save, next]);
    expect(texts(stored(cell))).toEqual(["a", "b", "c"]);
  });
});

describe("marking and unmarking a day without tasks", () => {
  it("marks today or a past day, and takes it back at once", async () => {
    for (const fields of [{}, { dayIndex: 1 }, { weekId: "2026-W49" }]) {
      const cell = seed(fields);
      expect(await actionsOf(cell).markDone()).toBe(true);
      expect(stored(cell).status).toBe("done");
      expect(stored(cell).completedAt).toEqual(expect.any(Number));
      expect(await actionsOf(cell).unmark()).toBe(true);
      expect(stored(cell)).toMatchObject({ status: "empty", completedAt: undefined, weekId: cell.weekId });
    }
  });

  it("never a future day, nor one of a track that needs tasks", async () => {
    for (const [cell, track] of [
      [dayOf({ dayIndex: SUNDAY }), gym],
      [dayOf({ weekId: "2027-W01", dayIndex: 0 }), gym],
      [dayOf({}, strict), strict],
    ] as const) {
      expect(await actionsOf(cell, track).markDone()).toBe(false);
    }
    expect(db.writes).toEqual([]);
  });

  it("doesn't send the checklist, so it can't erase one written on another device", async () => {
    await actionsOf(dayOf()).markDone();
    expect(db.writes).toEqual([{ kind: "upsert", id: dayOf().id, items: undefined }]);
  });

  it("a day with pending tasks isn't done even if it is marked: the store checks it too", async () => {
    const cell = seed({ status: "in-progress", items: [item("a"), item("b", true)] });
    await useGridStore.getState().markDayDone(cell);
    expect(stored(cell)).toMatchObject({ status: "in-progress", items: cell.items });
  });

  it("nor if its last task couldn't be deleted", async () => {
    db.hold = true;
    const cell = seed({ status: "in-progress", items: [item("a")] });
    const removed = actionsOf(cell).removeTask("a");
    const marked = actionsOf(cell).markDone();
    db.fail = true;
    await answer();
    db.fail = false;
    await answer();
    expect(await Promise.all([removed, marked])).toEqual([false, true]);
    expect(stored(cell)).toMatchObject({ status: "in-progress", items: [{ text: "a", done: false }] });
  });

  it("a day that stops being empty while it is being marked is not done", async () => {
    db.hold = true;
    const cell = dayOf();
    const day = actionsOf(cell);
    const saves = [day.markDone(), day.addTask("a")];
    await answer();
    await answer();
    await Promise.all(saves);
    expect(stored(cell)).toMatchObject({ status: "in-progress", items: [{ text: "a", done: false }] });
  });
});

describe("the note of a task day", () => {
  const note = { feeling: null, notes: "Leí en el bus", metric: "" };

  it("is stored without touching the list, the status or when it was completed", async () => {
    const pending = seed({ status: "in-progress", items: [item("a", true), item("b")] });
    expect(await actionsOf(pending).saveNote(note)).toBe(true);
    expect(stored(pending)).toEqual({ ...pending, reflection: { notes: "Leí en el bus" } });
    const done = seed({ status: "done", completedAt: 7, items: [item("a", true)] });
    await actionsOf(done).saveNote({ ...note, feeling: "flow" });
    expect(stored(done)).toEqual({ ...done, reflection: { notes: "Leí en el bus", rating: 5, feeling: "flow" } });
    expect(db.writes.map((w) => w.kind)).toEqual(["reflection", "reflection"]);
  });

  it("isn't sent again if it didn't change, and blank erases it", async () => {
    const cell = seed({ reflection: { notes: "Leí en el bus" } });
    await actionsOf(cell).saveNote(note);
    expect(db.writes).toEqual([]);
    await actionsOf(cell).saveNote({ ...note, notes: " " });
    expect(stored(cell).reflection).toBeUndefined();
  });

  it("with tasks on their way, both are stored", async () => {
    db.hold = true;
    const cell = dayOf();
    const day = actionsOf(cell);
    const saves = [day.addTask("a"), day.saveNote(note), day.addTask("b")];
    for (let i = 0; i < 3; i++) await answer();
    await Promise.all(saves);
    expect(texts(stored(cell))).toEqual(["a", "b"]);
    expect(stored(cell)).toMatchObject({ status: "in-progress", reflection: { notes: "Leí en el bus" } });
  });

  it("if it fails, it is kept to try again, and forgotten once saved", async () => {
    const cell = seed({ status: "in-progress", items: [item("a")] });
    db.fail = true;
    expect(await actionsOf(cell).saveNote(note)).toBe(false);
    expect(shown(cell)).toEqual(cell);
    expect(useUnsavedStore.getState().notes[cell.id]).toEqual(note);
    db.fail = false;
    await actionsOf(cell).saveNote(note);
    expect(useUnsavedStore.getState().notes).toEqual({});
  });
});

describe("nothing in the activity modal checks the pending tasks by itself", () => {
  const pending = [item("a", true), item("b"), item("c")];

  it("none of its actions does, whatever the day was", async () => {
    // toggleTask is the only one that checks, and only the task it is given.
    const uses: Record<keyof ReturnType<typeof actionsOf>, (day: ReturnType<typeof actionsOf>) => Promise<boolean>> = {
      addTask: (day) => day.addTask("nueva"),
      toggleTask: (day) => day.toggleTask("b"),
      renameTask: (day) => day.renameTask("b", "B"),
      removeTask: (day) => day.removeTask("a"),
      markDone: (day) => day.markDone(),
      unmark: (day) => day.unmark(),
      saveNote: (day) => day.saveNote({ feeling: "flow", notes: "x", metric: "" }),
    };
    expect(Object.keys(actionsOf(dayOf())).sort()).toEqual(Object.keys(uses).sort());
    for (const status of ["in-progress", "done", "empty"] as const) {
      for (const [name, use] of Object.entries(uses)) {
        const cell = seed({ status, items: pending });
        await use(actionsOf(cell));
        expect(stored(cell).items?.find((i) => i.id === "c")?.done, `${name} on ${status}`).toBe(false);
        expect(stored(cell).items?.find((i) => i.id === "b")?.done, `${name} on ${status}`).toBe(name === "toggleTask");
        if (name !== "saveNote" && name !== "markDone") expect(stored(cell).status, name).toBe("in-progress");
      }
    }
  });

  /** The buttons of the modal (their text or their name), and all its text. */
  function render(cell: Cell, track = gym) {
    const html = renderToStaticMarkup(<ActivityModal track={track} cell={cell} />);
    const buttons = [...html.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)].map(
      ([, tag, content]) => tag.match(/ aria-label="([^"]*)"/)?.[1] ?? content.replace(/<[^>]*>/g, "")
    );
    return { buttons, text: html.replace(/<[^>]*>/g, " ") };
  }

  it("with pending tasks it only offers to close, and the optional note", () => {
    const { buttons, text } = render(dayOf({ status: "in-progress", items: pending }));
    expect(buttons.filter((name) => !/«|: /.test(name))).toEqual(["Agregar tarea", "Añadir nota / calificación", "Cerrar"]);
    expect(buttons).toContain("Desmarcar: a");
    expect(buttons).toContain("Marcar como hecha: b");
    expect(text).toContain("1/3 hechas");
    expect(text).toContain("El día quedará hecho cuando marques todas las tareas.");
  });

  it("without tasks it offers to mark today, not tomorrow", () => {
    expect(render(dayOf()).buttons).toContain("Marcar día como hecho");
    const tomorrow = render(dayOf({ dayIndex: SUNDAY }));
    expect(tomorrow.buttons).not.toContain("Marcar día como hecho");
    expect(tomorrow.text).toContain("Este día aún no llega: puedes planear tareas, pero no marcarlo como hecho.");
    expect(render(dayOf({}, strict), strict).buttons).not.toContain("Marcar día como hecho");
  });

  it("a done day offers to unmark it, a session one too", () => {
    expect(render(dayOf({ status: "done" })).buttons).toContain("Desmarcar día");
    expect(render(dayOf({ status: "done" })).buttons).not.toContain("Marcar día como hecho");
    expect(render(dayOf({ status: "done" }, guitar), guitar).buttons).toContain("Desmarcar día");
    expect(render(dayOf({}, guitar), guitar).buttons).not.toContain("Desmarcar día");
  });
});
