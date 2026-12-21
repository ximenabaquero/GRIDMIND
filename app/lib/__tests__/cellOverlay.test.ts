import { describe, expect, it } from "vitest";
import { changedCells, overlayCells } from "@/app/lib/cellOverlay";
import type { Cell, CellStatus } from "@/app/lib/types";

const cell = (weekId: string, dayIndex: number, status: CellStatus = "empty"): Cell => ({
  id: `trk_${weekId}_${dayIndex}`,
  trackId: "trk",
  weekId,
  dayIndex,
  status,
});
const byId = (...cells: Cell[]) => Object.fromEntries(cells.map((c) => [c.id, c]));

describe("changedCells", () => {
  const a = cell("2026-W51", 0);
  const b = cell("2026-W51", 1);

  it("is empty for the same map", () => {
    const m = byId(a, b);
    expect(changedCells(m, m)).toEqual([]);
  });

  it("returns new cells and cells replaced by another object", () => {
    const b2 = { ...b, status: "done" as const };
    const c = cell("2026-W51", 2);
    expect(changedCells(byId(a, b), byId(a, b2, c))).toEqual([b2, c]);
  });

  it("does not report cells that are gone (the grid moved to another week)", () => {
    expect(changedCells(byId(a, b), {})).toEqual([]);
  });
});

describe("overlayCells", () => {
  const inWeek = new Set(["2026-W51"]);
  const pick = (c: Cell) => (inWeek.has(c.weekId) ? c : null);
  const a = cell("2026-W51", 0);
  const base = byId(a);

  it("adds and replaces cells, latest wins", () => {
    const a2 = { ...a, status: "done" as const };
    const b = cell("2026-W51", 1);
    const next = overlayCells(base, [b, a2], pick);
    expect(next).toEqual(byId(a2, b));
    expect(base).toEqual(byId(a)); // base untouched
  });

  it("removes a cell when pick returns null, ignores one that isn't there", () => {
    expect(overlayCells(base, [{ ...a, weekId: "2026-W50" }], pick)).toEqual({});
    expect(overlayCells(base, [cell("2026-W40", 3)], pick)).toBe(base);
  });

  it("returns base itself when nothing changes", () => {
    expect(overlayCells(base, [a], pick)).toBe(base);
    expect(overlayCells(base, [], pick)).toBe(base);
  });

  it("compares entries with `same`", () => {
    const status = (c: Cell) => c.status;
    const statuses = overlayCells({}, [a], status);
    expect(overlayCells(statuses, [{ ...a }], status, (x, y) => x === y)).toBe(statuses);
  });
});
