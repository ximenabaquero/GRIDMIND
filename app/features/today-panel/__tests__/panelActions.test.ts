import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Cell, Track } from "@/app/lib/types";

// The panel saves nothing by itself: these are the two things it calls.
const mocks = vi.hoisted(() => ({
  dayActions: {
    addTask: vi.fn(async () => true),
    toggleTask: vi.fn(async () => true),
    renameTask: vi.fn(async () => true),
    removeTask: vi.fn(async () => false),
  },
  taskDayActions: vi.fn(),
  moveTask: vi.fn(),
}));
vi.mock("@/app/features/activity/taskDay", () => ({ taskDayActions: mocks.taskDayActions }));
vi.mock("@/app/store/gridStore", () => ({ useGridStore: { getState: () => ({ moveTask: mocks.moveTask }) } }));

const { addTask, dropDraggedTask, moveTask, removeTask, renameTask, toggleTask, useTaskMoves } = await import(
  "@/app/features/today-panel/panelActions"
);

const track: Track = {
  id: "uni",
  name: "Universidad",
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  // As tracks saved long ago have it.
  config: { kind: "effort", mustHaveItems: true } as never,
};
const cell: Cell = {
  id: "uni_2026-W51_3",
  trackId: "uni",
  weekId: "2026-W51",
  dayIndex: 3,
  status: "in-progress",
  items: [{ id: "t", text: "Parcial física", done: false }],
};
const task = { item: cell.items![0], cell, track, dateKey: "2026-12-17", daysAgo: 2 };

describe("the actions of the panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.taskDayActions.mockReturnValue(mocks.dayActions);
    useTaskMoves.setState({ dragged: null, overDay: null, moving: {} });
  });

  it("checks, edits, deletes and adds through the actions of the activity modal", async () => {
    expect(await toggleTask(task)).toBe(true);
    expect(await renameTask(task, "Parcial de física")).toBe(true);
    expect(await removeTask(task)).toBe(false);
    expect(await addTask(track, cell, "Nueva")).toBe(true);

    expect(mocks.dayActions.toggleTask).toHaveBeenCalledWith("t");
    expect(mocks.dayActions.renameTask).toHaveBeenCalledWith("t", "Parcial de física");
    expect(mocks.dayActions.removeTask).toHaveBeenCalledWith("t");
    expect(mocks.dayActions.addTask).toHaveBeenCalledWith("Nueva");
    // Always for the task's own track and day, with the config as that modal reads it.
    expect(mocks.taskDayActions).toHaveBeenCalledTimes(4);
    for (const [ofTrack, config, day] of mocks.taskDayActions.mock.calls) {
      expect(ofTrack).toBe(track);
      expect(config).toMatchObject({ kind: "task-based", taskMode: { mustHaveItems: true } });
      expect(day).toBe(cell);
    }
  });

  it("moves through gridStore.moveTask, and hides the task from the panel until it ends", async () => {
    let finish: (moved: boolean) => void = () => {};
    mocks.moveTask.mockReturnValue(new Promise<boolean>((resolve) => (finish = resolve)));
    const to: Cell = { id: "uni_2026-W51_5", trackId: "uni", weekId: "2026-W51", dayIndex: 5, status: "empty" };

    const moved = moveTask(task, "2026-12-19", to);
    expect(mocks.moveTask).toHaveBeenCalledWith("uni", "2026-12-17", "2026-12-19", "t", { from: cell, to });
    expect(useTaskMoves.getState().moving).toEqual({ "uni_2026-W51_3:t": true });

    finish(false);
    expect(await moved).toBe(false);
    expect(useTaskMoves.getState().moving).toEqual({});
  });

  it("a dropped task goes to that day of the displayed week, only in the row of its track", async () => {
    mocks.moveTask.mockResolvedValue(true);

    useTaskMoves.getState().startDrag(task);
    useTaskMoves.getState().dragOver(1);
    expect(await dropDraggedTask("gym", "2026-W52", 1)).toBe(false);
    expect(mocks.moveTask).not.toHaveBeenCalled();
    // The drag is over either way.
    expect(useTaskMoves.getState()).toMatchObject({ dragged: null, overDay: null });

    useTaskMoves.getState().startDrag(task);
    expect(await dropDraggedTask("uni", "2026-W52", 1)).toBe(true);
    expect(mocks.moveTask).toHaveBeenCalledWith("uni", "2026-12-17", "2026-12-22", "t", { from: cell, to: undefined });

    // Nothing is being dragged.
    expect(await dropDraggedTask("uni", "2026-W52", 2)).toBe(false);
    expect(mocks.moveTask).toHaveBeenCalledTimes(1);
  });
});
