import { describe, expect, it } from "vitest";
import { checkAllItems, countPendingItems, nextCellStatus, unmarkDay } from "@/app/lib/cellStatus";
import type { CellStatus, Item } from "@/app/lib/types";

const item = (id: string, done: boolean): Item => ({ id, text: `item ${id}`, done });
const ALL_STATUSES: CellStatus[] = ["empty", "in-progress", "done", "ghost"];
const PARTIAL = [item("a", true), item("b", false)];
const NONE = [item("a", false), item("b", false)];
const ALL = [item("a", true), item("b", true)];

describe("nextCellStatus: the done rule", () => {
  describe("task-based cell with items: the status always comes from the items", () => {
    it.each(ALL_STATUSES)("completing with every item checked → done (previous %s)", (prev) => {
      expect(nextCellStatus("task-based", prev, { type: "complete", items: ALL })).toBe("done");
    });

    it.each(ALL_STATUSES)("completing with pending items is NOT done (previous %s)", (prev) => {
      expect(nextCellStatus("task-based", prev, { type: "complete", items: PARTIAL })).toBe("in-progress");
      expect(nextCellStatus("task-based", prev, { type: "complete", items: NONE })).toBe("in-progress");
    });

    it("adding an unchecked task to a done day reopens it: in-progress", () => {
      // Done without tasks (a habit), and done with its tasks checked.
      expect(nextCellStatus("task-based", "done", { type: "items", items: [item("new", false)] })).toBe("in-progress");
      expect(nextCellStatus("task-based", "done", { type: "items", items: [...ALL, item("new", false)] })).toBe("in-progress");
    });

    it.each(ALL_STATUSES)("unchecked tasks only → in-progress (previous %s)", (prev) => {
      expect(nextCellStatus("task-based", prev, { type: "items", items: NONE })).toBe("in-progress");
    });

    it("an edit gives the same status as a completion with the same items", () => {
      for (const items of [ALL, PARTIAL, NONE]) {
        expect(nextCellStatus("task-based", "done", { type: "items", items })).toBe(
          nextCellStatus("task-based", "done", { type: "complete", items })
        );
      }
    });

    it("unchecking an item of a done cell drops it to in-progress", () => {
      expect(nextCellStatus("task-based", "done", { type: "items", items: PARTIAL })).toBe("in-progress");
    });
  });

  describe("task-based cell without items", () => {
    it.each(ALL_STATUSES)("completing it → done (previous %s)", (prev) => {
      expect(nextCellStatus("task-based", prev, { type: "complete" })).toBe("done");
      expect(nextCellStatus("task-based", prev, { type: "complete", items: [] })).toBe("done");
    });

    it("removing the last item leaves it empty; a ghost stays a ghost", () => {
      expect(nextCellStatus("task-based", "done", { type: "items", items: [] })).toBe("empty");
      expect(nextCellStatus("task-based", "in-progress", { type: "items", items: [] })).toBe("empty");
      expect(nextCellStatus("task-based", "ghost", { type: "items", items: [] })).toBe("ghost");
    });
  });

  describe("session-based cell", () => {
    it.each(ALL_STATUSES)("saving a session → done whatever its items (previous %s)", (prev) => {
      expect(nextCellStatus("session-based", prev, { type: "complete" })).toBe("done");
      expect(nextCellStatus("session-based", prev, { type: "complete", items: NONE })).toBe("done");
    });

    it.each(ALL_STATUSES)("editing its checklist doesn't decide the status: null (previous %s)", (prev) => {
      for (const items of [ALL, PARTIAL, NONE, []]) {
        expect(nextCellStatus("session-based", prev, { type: "items", items })).toBeNull();
      }
    });
  });
});

describe("unmarkDay", () => {
  it("a day without tasks → empty", () => {
    expect(unmarkDay("task-based", undefined)).toEqual({ status: "empty" });
    expect(unmarkDay("task-based", [])).toEqual({ status: "empty", items: [] });
  });

  it("with unchecked tasks → in-progress, tasks as they are", () => {
    expect(unmarkDay("task-based", PARTIAL)).toEqual({ status: "in-progress", items: PARTIAL });
  });

  it("with every task checked → in-progress, and the tasks stay unchecked", () => {
    const checked = ALL.map((i) => ({ ...i, completedAt: 5 }));
    const { status, items } = unmarkDay("task-based", checked);
    expect(status).toBe("in-progress");
    expect(items).toEqual(NONE);
    // The rule agrees: an edit afterwards doesn't mark the day again.
    expect(nextCellStatus("task-based", status, { type: "items", items: items! })).toBe("in-progress");
  });

  it("a session day → empty whatever its checklist, which isn't written", () => {
    expect(unmarkDay("session-based", PARTIAL)).toEqual({ status: "empty" });
    expect(unmarkDay("session-based", ALL)).toEqual({ status: "empty" });
  });
});

describe("countPendingItems", () => {
  it("counts unchecked items", () => {
    expect(countPendingItems(undefined)).toBe(0);
    expect(countPendingItems([])).toBe(0);
    expect(countPendingItems(ALL)).toBe(0);
    expect(countPendingItems(PARTIAL)).toBe(1);
    expect(countPendingItems(NONE)).toBe(2);
  });
});

describe("checkAllItems", () => {
  it("checks the pending items with completedAt, keeps the checked ones as they are", () => {
    const done = { ...item("a", true), completedAt: 1 };
    const result = checkAllItems([done, item("b", false)], 99);
    expect(result[0]).toBe(done);
    expect(result[1]).toEqual({ ...item("b", true), completedAt: 99 });
    expect(countPendingItems(result)).toBe(0);
  });

  it("makes a completion of those items done under the rule", () => {
    expect(nextCellStatus("task-based", "in-progress", { type: "complete", items: checkAllItems(NONE, 5) })).toBe("done");
  });
});
