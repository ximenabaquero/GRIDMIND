import { describe, expect, it, vi } from "vitest";
import type { Cell } from "@/app/lib/types";
import { applyToPanel, getPanelStatus } from "@/app/features/today-panel/usePanelCells";
import type { PanelCells } from "@/app/features/today-panel/usePanelCells";

// Only the pure parts of the hook are tested: nothing is read.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const cell = (id: string, fields: Partial<Cell> = {}): Cell => {
  const [trackId, weekId, dayIndex] = id.split("_");
  return { id, trackId, weekId, dayIndex: Number(dayIndex), status: "empty", ...fields };
};

describe("getPanelStatus", () => {
  const view = { todayKey: "2026-12-19", attempt: 0 };

  it("is loading until the read of today's weeks ends", () => {
    expect(getPanelStatus(view, null)).toEqual({ loading: true, failed: false });
    expect(getPanelStatus(view, { ...view, failed: false })).toEqual({ loading: false, failed: false });
    // The read that ended was for another day.
    expect(getPanelStatus(view, { todayKey: "2026-12-18", attempt: 0, failed: false })).toEqual({
      loading: true,
      failed: false,
    });
  });

  it("keeps the failure up while a retry is in flight", () => {
    const failed = { ...view, failed: true };
    expect(getPanelStatus(view, failed)).toEqual({ loading: false, failed: true });
    expect(getPanelStatus({ ...view, attempt: 1 }, failed)).toEqual({ loading: true, failed: true });
    expect(getPanelStatus({ ...view, attempt: 1 }, { ...view, attempt: 1, failed: false })).toEqual({
      loading: false,
      failed: false,
    });
  });
});

describe("applyToPanel", () => {
  const stored = cell("uni_2026-W51_3");
  const panel: PanelCells = {
    todayKey: "2026-12-19",
    weekIds: new Set(["2026-W50", "2026-W51"]),
    cells: { [stored.id]: stored },
  };

  it("takes the changed cells of its weeks, new ones included", () => {
    const changed = cell(stored.id, { status: "in-progress", items: [{ id: "a", text: "A", done: false }] });
    const added = cell("gym_2026-W50_0", { status: "done" });
    const next = applyToPanel(panel, [changed, added]);
    expect(next.cells).toEqual({ [stored.id]: changed, [added.id]: added });
    expect(panel.cells).toEqual({ [stored.id]: stored });
  });

  it("ignores the cells of other weeks, and stays the same object when nothing changes", () => {
    expect(applyToPanel(panel, [cell("uni_2026-W40_0", { status: "done" })])).toBe(panel);
    expect(applyToPanel(panel, [stored])).toBe(panel);
    expect(applyToPanel(panel, [])).toBe(panel);
  });
});
