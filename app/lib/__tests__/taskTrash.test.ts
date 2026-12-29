import { describe, expect, it } from "vitest";
import type { Item } from "@/app/lib/types";
import {
  freshOnly,
  MAX_TRASHED,
  readTrash,
  restoreInto,
  timeLeft,
  timeLeftLabel,
  TRASH_HOURS,
  TRASH_MS,
  trashedItem,
  withTrashed,
  withoutTrashed,
  type TrashedTask,
} from "@/app/lib/taskTrash";

const NOW = Date.parse("2026-12-19T16:00:00Z");
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const item = (id: string, done = false): Item => ({ id, text: `Tarea ${id}`, done });
function entry(id: string, fields: Partial<TrashedTask> = {}): TrashedTask {
  return { id, trackId: "uni", weekId: "2026-W51", dayIndex: 5, index: 0, item: item(id), deletedAt: NOW, ...fields };
}
const ids = (entries: readonly TrashedTask[]) => entries.map((e) => e.id);

describe("how long a deleted task can be recovered", () => {
  it("is twelve hours from the moment it was deleted", () => {
    expect(TRASH_HOURS).toBe(12);
    expect(TRASH_MS).toBe(12 * HOUR);
    const deleted = entry("a");
    expect(timeLeft(deleted, NOW)).toBe(12 * HOUR);
    expect(timeLeft(deleted, NOW + 11 * HOUR + 59 * MINUTE)).toBe(MINUTE);
    expect(timeLeft(deleted, NOW + 12 * HOUR)).toBe(0);
    expect(timeLeft(deleted, NOW + 13 * HOUR)).toBeLessThan(0);
  });

  it("freshOnly drops the ones whose time is over, and returns the same list when none is", () => {
    const entries = [entry("new", { deletedAt: NOW - HOUR }), entry("old", { deletedAt: NOW - 12 * HOUR })];
    expect(ids(freshOnly(entries, NOW))).toEqual(["new"]);
    const fresh = [entry("a"), entry("b", { deletedAt: NOW - 11 * HOUR })];
    expect(freshOnly(fresh, NOW)).toBe(fresh);
  });

  it("says the time left in words", () => {
    expect(timeLeftLabel(12 * HOUR)).toBe("quedan 12 h");
    expect(timeLeftLabel(11 * HOUR + 20 * MINUTE + 59_000)).toBe("quedan 11 h 20 min");
    expect(timeLeftLabel(HOUR)).toBe("queda 1 h");
    expect(timeLeftLabel(HOUR + MINUTE)).toBe("quedan 1 h 1 min");
    expect(timeLeftLabel(5 * MINUTE)).toBe("quedan 5 min");
    expect(timeLeftLabel(MINUTE)).toBe("queda 1 min");
    expect(timeLeftLabel(30_000)).toBe("queda menos de 1 min");
    // Between two looks at the list, a task can be shown a little past its time.
    expect(timeLeftLabel(-20_000)).toBe("queda menos de 1 min");
  });
});

describe("the list of deleted tasks", () => {
  it("has the newest first", () => {
    const first = withTrashed([], entry("a"), NOW);
    expect(ids(withTrashed(first, entry("b", { deletedAt: NOW + 5 }), NOW + 5))).toEqual(["b", "a"]);
  });

  it("drops the expired ones when another task comes in", () => {
    const entries = [entry("old", { deletedAt: NOW - 13 * HOUR })];
    expect(ids(withTrashed(entries, entry("new"), NOW))).toEqual(["new"]);
  });

  it("keeps a task once: deleted again after being recovered, as it was deleted last", () => {
    const before = entry("e1", { item: { ...item("t"), text: "antes" }, deletedAt: NOW - HOUR });
    const again = entry("e2", { item: { ...item("t"), text: "después" } });
    const entries = withTrashed([before, entry("other")], again, NOW);
    expect(ids(entries)).toEqual(["e2", "other"]);
    expect(entries[0].item.text).toBe("después");
    // The same id in another day or another track is another task.
    const elsewhere = entry("e3", { item: item("t"), dayIndex: 2 });
    expect(ids(withTrashed(entries, elsewhere, NOW))).toEqual(["e3", "e2", "other"]);
  });

  it(`keeps ${MAX_TRASHED} at most: the oldest go`, () => {
    let entries: TrashedTask[] = [];
    for (let i = 0; i < MAX_TRASHED + 3; i++) entries = withTrashed(entries, entry(`e${i}`, { item: item(`t${i}`) }), NOW);
    expect(entries).toHaveLength(MAX_TRASHED);
    expect(entries[0].id).toBe(`e${MAX_TRASHED + 2}`);
    expect(ids(entries)).not.toContain("e0");
  });

  it("withoutTrashed takes one out, and returns the same list when it isn't there", () => {
    const entries = [entry("a"), entry("b")];
    expect(ids(withoutTrashed(entries, "a"))).toEqual(["b"]);
    expect(withoutTrashed(entries, "zzz")).toBe(entries);
  });
});

describe("putting a task back in its day", () => {
  const list = [item("a"), item("b"), item("c")];

  it("goes where it was", () => {
    expect(restoreInto(list, item("x"), 0).map((i) => i.id)).toEqual(["x", "a", "b", "c"]);
    expect(restoreInto(list, item("x"), 2).map((i) => i.id)).toEqual(["a", "b", "x", "c"]);
    expect(restoreInto(list, item("x"), 3).map((i) => i.id)).toEqual(["a", "b", "c", "x"]);
  });

  it("goes at the end of a list that is shorter now, and first in one that is empty", () => {
    expect(restoreInto([item("a")], item("x"), 7).map((i) => i.id)).toEqual(["a", "x"]);
    expect(restoreInto([], item("x"), 4).map((i) => i.id)).toEqual(["x"]);
    expect(restoreInto(list, item("x"), -3).map((i) => i.id)).toEqual(["x", "a", "b", "c"]);
  });

  it("is not added twice: a day that already has it is left as it is", () => {
    expect(restoreInto(list, item("b"), 0)).toBe(list);
  });

  it("does not change the list it was given", () => {
    const before = [...list];
    restoreInto(list, item("x"), 1);
    expect(list).toEqual(before);
  });
});

describe("what the trash keeps of a task", () => {
  it("is its text, whether it was done and when: never its files", () => {
    const withFile: Item = {
      id: "t",
      text: "Entregar informe",
      done: true,
      completedAt: 77,
      files: [{ id: "f", name: "informe.pdf", key: "u/x/f/informe.pdf", size: 1, type: "application/pdf", at: 1 }],
    };
    expect(trashedItem(withFile)).toEqual({ id: "t", text: "Entregar informe", done: true, completedAt: 77 });
    expect(trashedItem(item("a"))).toEqual({ id: "a", text: "Tarea a", done: false });
  });

  it("and what it keeps of its «Empezar con IA», so a recovered task comes back with it", () => {
    const withNotes: Item = {
      id: "t",
      text: "Entregar informe",
      done: false,
      ai: { outcome: "Dos páginas", approach: "plan", minutes: 30, prompt: "Mi prompt" },
    };
    expect(trashedItem(withNotes)).toEqual(withNotes);
    // Read back from the device, it is tidied like anything else that was stored.
    const stored = [entry("a", { item: { ...item("a"), ai: { minutes: 15, approach: "nope", prompt: " Mi prompt " } as never } })];
    expect(readTrash(JSON.parse(JSON.stringify(stored)), NOW)[0].item).toEqual({
      ...item("a"),
      ai: { minutes: 15, prompt: "Mi prompt" },
    });
    // One that kept nothing has no trace of it.
    expect("ai" in readTrash(JSON.parse(JSON.stringify([entry("b")])), NOW)[0].item).toBe(false);
  });
});

describe("reading the list a device has stored", () => {
  it("gives back what was stored, newest first", () => {
    const saved = [entry("a", { deletedAt: NOW - 2 * HOUR }), entry("b", { deletedAt: NOW - HOUR })];
    const read = readTrash(JSON.parse(JSON.stringify(saved)), NOW);
    expect(read).toEqual([saved[1], saved[0]]);
  });

  it("leaves out the ones whose twelve hours are over", () => {
    const saved = [entry("late", { deletedAt: NOW - 12 * HOUR }), entry("ok", { deletedAt: NOW - 12 * HOUR + 1 })];
    expect(ids(readTrash(saved, NOW))).toEqual(["ok"]);
  });

  it("gives nothing for what isn't a list", () => {
    for (const saved of [null, undefined, "x", 3, {}, { entries: [] }]) expect(readTrash(saved, NOW)).toEqual([]);
  });

  it("leaves out the entries that are not well formed, and keeps the rest", () => {
    const good = entry("good");
    const bad: unknown[] = [
      null,
      "text",
      { ...good, id: "" },
      { ...good, id: "x".repeat(201) },
      { ...good, id: "line\nbreak" },
      { ...good, id: "b1", trackId: 5 },
      { ...good, id: "b2", weekId: "2026-51" },
      { ...good, id: "b3", weekId: "2026-W54" },
      { ...good, id: "b4", dayIndex: 7 },
      { ...good, id: "b5", dayIndex: 1.5 },
      { ...good, id: "b6", index: -1 },
      { ...good, id: "b7", deletedAt: "ayer" },
      { ...good, id: "b8", deletedAt: Number.NaN },
      { ...good, id: "b9", item: null },
      { ...good, id: "b10", item: { id: "t", text: "", done: false } },
      { ...good, id: "b11", item: { id: "t", text: "   ", done: false } },
      { ...good, id: "b12", item: { id: "t", text: "x".repeat(20_001), done: false } },
      { ...good, id: "b13", item: { id: "t", text: "ok", done: "no" } },
      { ...good, id: "b14", item: { id: 7, text: "ok", done: false } },
      { ...good, id: "b15", item: { id: "", text: "ok", done: false } },
    ];
    expect(ids(readTrash([...bad, good], NOW))).toEqual(["good"]);
  });

  it("takes a task of any age: ids of any maker, and a text as long as the app lets it be", () => {
    const old = entry("e1", {
      trackId: "trk_uni",
      item: { id: "tarea 3:á/b", text: "x".repeat(20_000), done: false },
    });
    expect(readTrash(JSON.parse(JSON.stringify([old])), NOW)).toEqual([old]);
  });

  it("keeps only the fields it knows: nothing else comes back from storage", () => {
    const saved = [
      {
        ...entry("a"),
        extra: "x",
        item: { id: "t", text: "Leer", done: true, completedAt: 9, files: [{ key: "u/other/f/x.pdf" }], html: "<b>" },
      },
    ];
    expect(readTrash(saved, NOW)).toEqual([
      { ...entry("a"), item: { id: "t", text: "Leer", done: true, completedAt: 9 } },
    ]);
  });

  it("never gives more than the usual time to a date ahead of the clock", () => {
    const [read] = readTrash([entry("a", { deletedAt: NOW + 30 * 24 * HOUR })], NOW);
    expect(read.deletedAt).toBe(NOW);
    expect(timeLeft(read, NOW)).toBe(12 * HOUR);
  });

  it("keeps an entry once, and no more than the most it holds", () => {
    expect(ids(readTrash([entry("a"), entry("a")], NOW))).toEqual(["a"]);
    const many = Array.from({ length: MAX_TRASHED + 10 }, (_, i) => entry(`e${i}`, { deletedAt: NOW - i }));
    const read = readTrash(many, NOW);
    expect(read).toHaveLength(MAX_TRASHED);
    expect(read[0].id).toBe("e0");
  });
});
