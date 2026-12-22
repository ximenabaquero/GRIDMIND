import { describe, expect, it, vi } from "vitest";
import type { Cell, Item } from "@/app/lib/types";
import { CellNotSavedError, createCellWrites, type CellWrite } from "@/app/store/cellWrites";

const base: Cell = { id: "gym_2026-W51_5", trackId: "gym", weekId: "2026-W51", dayIndex: 5, status: "empty" };
const list = (...names: string[]): Item[] => names.map((name) => ({ id: name, text: name, done: false }));
const names = (cell: Cell | null | undefined) => (cell?.items ?? []).map((item) => item.text).join("");

/** A queue whose writes are answered by hand, in the order they were sent. */
function setup() {
  const sent: { cell: Cell; answer: (row?: Partial<Cell>) => Promise<void>; fail: () => Promise<void> }[] = [];
  const screen: { cell: Cell | null; saving: boolean } = { cell: null, saving: false };
  const show = vi.fn((_: string, cell: Cell | null, saving: boolean) => {
    if (cell) screen.cell = cell;
    screen.saving = saving;
  });
  const writes = createCellWrites(show);
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve));
  const send = (cell: Cell) =>
    new Promise<Cell>((resolve, reject) => {
      sent.push({
        cell,
        answer: (row) => (resolve({ ...cell, ...row }), flush()),
        fail: () => (reject(new Error("offline")), flush()),
      });
    });
  const tasks = (...items: string[]): CellWrite => ({
    whole: "tasks",
    apply: (cell) => ({ ...cell, items: list(...items), status: items.length > 0 ? "in-progress" : "empty" }),
    send,
  });
  const note = (notes: string): CellWrite => ({ whole: "reflection", apply: (cell) => ({ ...cell, reflection: { notes } }), send });
  const done: CellWrite = { apply: (cell) => ({ ...cell, status: "done" }), send };
  return { writes, sent, screen, show, tasks, note, done };
}

describe("createCellWrites", () => {
  it("shows every change at once, with one write in flight and only the newest list after it", async () => {
    const { writes, sent, screen, tasks } = setup();
    const saves = ["a", "ab", "abc", "abcd", "abcde"].map((s) => writes.save(base, tasks(...s)));
    expect(names(screen.cell)).toBe("abcde");
    expect(sent.map((w) => names(w.cell))).toEqual(["a"]);

    await sent[0].answer();
    expect(sent.map((w) => names(w.cell))).toEqual(["a", "abcde"]);
    expect(names(screen.cell)).toBe("abcde"); // the answer of "a" doesn't hide the rest
    expect(screen.saving).toBe(true);

    await sent[1].answer();
    expect(screen.saving).toBe(false);
    expect((await Promise.all(saves)).map(names)).toEqual(["a", "abcde", "abcde", "abcde", "abcde"]);
    expect(sent).toHaveLength(2);
  });

  it("a write that fails goes in the next one, if there is one: nobody hears about it", async () => {
    const { writes, sent, screen, tasks } = setup();
    const first = writes.save(base, tasks("a"));
    const second = writes.save(base, tasks("a", "b"));
    await sent[0].fail();
    expect(names(screen.cell)).toBe("ab");
    await sent[1].answer();
    expect([names(await first), names(await second)]).toEqual(["ab", "ab"]);
  });

  it("if the last one fails too, the cell goes back to the last stored list and all of them reject", async () => {
    const { writes, sent, screen, tasks } = setup();
    void writes.save(base, tasks("a"));
    await sent[0].answer();
    const order: string[] = [];
    const lost = ["ab", "abc"].map((s) =>
      writes.save(base, tasks(...s)).catch((error: unknown) => {
        order.push(s);
        return error;
      })
    );
    // The first run ended: this one starts from what the caller says is stored.
    expect(sent).toHaveLength(2);
    await sent[1].fail();
    await sent[2].fail();
    expect(names(screen.cell)).toBe("");
    const errors = await Promise.all(lost);
    expect(errors.every((e) => e instanceof CellNotSavedError && names(e.shown) === "abc")).toBe(true);
    expect(order).toEqual(["abc", "ab"]); // newest first
    expect(screen.saving).toBe(false);
  });

  it("goes back to the last list stored in the same run, not to the first one", async () => {
    const { writes, sent, screen, tasks } = setup();
    void writes.save(base, tasks("a"));
    const lost = writes.save(base, tasks("a", "b"));
    const undone = expect(lost).rejects.toThrow("offline");
    await sent[0].answer();
    await sent[1].fail();
    await undone;
    expect(names(screen.cell)).toBe("a");
  });

  it("a note waits its turn and neither changes the list nor is lost with it", async () => {
    const { writes, sent, screen, tasks, note } = setup();
    const lost = expect(writes.save(base, tasks("a"))).rejects.toThrow("offline");
    void writes.save(base, note("hola"));
    expect(screen.cell).toMatchObject({ reflection: { notes: "hola" }, status: "in-progress" });
    expect(sent).toHaveLength(1);
    await sent[0].fail();
    await lost;
    expect(names(sent[1].cell)).toBe("");
    await sent[1].answer();
    expect(screen.cell).toMatchObject({ reflection: { notes: "hola" }, status: "empty" });
  });

  it("each change applies to what is stored when it is sent, not to what was on screen", async () => {
    const { writes, sent, tasks, done } = setup();
    const lost = expect(writes.save(base, tasks("a"))).rejects.toThrow();
    void writes.save(base, done);
    await sent[0].fail();
    await lost;
    expect(sent[1].cell).toMatchObject({ status: "done" });
    expect(sent[1].cell.items).toBeUndefined();
  });

  it("a cell nobody has read isn't shown until its row comes back", async () => {
    const { writes, sent, screen, show, tasks } = setup();
    void writes.save(base, tasks("a"), false);
    expect(show).toHaveBeenLastCalledWith(base.id, null, true);
    expect(writes.unsaved(base.id)).toBeUndefined();
    await sent[0].answer({ reflection: { notes: "de antes" } });
    expect(screen).toMatchObject({ cell: { reflection: { notes: "de antes" } }, saving: false });
  });

  it("the changes on their way go over rows that were read before them", async () => {
    const { writes, sent, tasks } = setup();
    void writes.save(base, tasks("a"), false);
    const row: Cell = { ...base, status: "done", session: { duration: 60, startedAt: 1 } };
    expect(writes.overRows([row], new Set(["2026-W50"]))).toEqual([]);
    expect(writes.overRows([row], new Set(["2026-W51"]))).toEqual([{ ...row, status: "in-progress", items: list("a") }]);
    await sent[0].answer();
    expect(writes.overRows([row], new Set(["2026-W51"]))).toEqual([]);
  });

  it("cells don't wait for each other", () => {
    const { writes, sent, tasks } = setup();
    void writes.save(base, tasks("a"));
    void writes.save({ ...base, id: "gym_2026-W51_6", dayIndex: 6 }, tasks("b"));
    expect(sent.map((w) => w.cell.dayIndex)).toEqual([5, 6]);
  });
});
