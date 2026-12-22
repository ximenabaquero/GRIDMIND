import { describe, expect, it } from "vitest";
import type { Cell, Item, Track } from "@/app/lib/types";
import {
  OVERDUE_DAYS,
  addDays,
  cellOn,
  dateKeyOf,
  formatOverdueDay,
  gridDayOf,
  panelSummary,
  panelWeekIds,
  selectOverdueTasks,
  selectTodayTasks,
  taskKey,
} from "@/app/features/today-panel/panelTasks";

const track = (id: string, order: number, fields: Partial<Track> = {}): Track => ({
  id,
  name: id.toUpperCase(),
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
  ...fields,
});
const uni = track("uni", 0);
const gym = track("gym", 1);
const old = track("old", 2, { archivedAt: 1 });
const tracks = [uni, gym, old];

const todo = (id: string): Item => ({ id, text: `Tarea ${id}`, done: false });
const done = (id: string): Item => ({ id, text: `Tarea ${id}`, done: true, completedAt: 1 });

/** The cell of a track on a calendar date. */
function cell(trackId: string, dateKey: string, items: Item[], fields: Partial<Cell> = {}): Cell {
  const { weekId, dayIndex } = gridDayOf(dateKey);
  return { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex, status: "in-progress", items, ...fields };
}
const ids = (tasks: { item: Item }[]) => tasks.map((task) => task.item.id);

// A Saturday: day 5 of 2026-W51.
const TODAY = "2026-12-19";

describe("the days of the panel", () => {
  it("adds days across months and years", () => {
    expect(addDays("2026-12-19", 1)).toBe("2026-12-20");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-05", -14)).toBe("2026-12-22");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("finds a date in the grid, and back", () => {
    expect(gridDayOf("2026-12-19")).toEqual({ weekId: "2026-W51", dayIndex: 5 });
    expect(gridDayOf("2026-12-20")).toEqual({ weekId: "2026-W51", dayIndex: 6 });
    expect(gridDayOf("2026-12-21")).toEqual({ weekId: "2026-W52", dayIndex: 0 });
    // The first days of January belong to the last week of the year before.
    expect(gridDayOf("2027-01-03")).toEqual({ weekId: "2026-W53", dayIndex: 6 });
    expect(gridDayOf("2027-01-04")).toEqual({ weekId: "2027-W01", dayIndex: 0 });
    for (const dateKey of ["2026-12-19", "2026-12-31", "2027-01-01", "2027-01-04", "2028-02-29"]) {
      expect(dateKeyOf(gridDayOf(dateKey))).toBe(dateKey);
    }
  });

  it("needs the weeks of the last 14 days, today's and tomorrow's", () => {
    expect(panelWeekIds("2026-12-19")).toEqual(["2026-W49", "2026-W50", "2026-W51"]);
    // On a Sunday, tomorrow is another week.
    expect(panelWeekIds("2026-12-20")).toEqual(["2026-W49", "2026-W50", "2026-W51", "2026-W52"]);
    // Across the year.
    expect(panelWeekIds("2027-01-05")).toEqual(["2026-W52", "2026-W53", "2027-W01"]);
  });

  it("labels the day a pending task was for", () => {
    expect(formatOverdueDay("2026-12-18", TODAY)).toBe("Ayer");
    expect(formatOverdueDay("2026-12-14", TODAY)).toBe("Lun 14");
    expect(formatOverdueDay("2026-12-06", TODAY)).toBe("Dom 6");
    expect(formatOverdueDay("2026-12-31", "2027-01-01")).toBe("Ayer");
    expect(formatOverdueDay("2026-12-30", "2027-01-05")).toBe("Mié 30");
  });

  it("gives the cell of a day, empty when it has no row", () => {
    const stored = cell("uni", TODAY, [todo("a")]);
    expect(cellOn({ [stored.id]: stored }, "uni", gridDayOf(TODAY))).toBe(stored);
    expect(cellOn({}, "uni", gridDayOf("2026-12-21"))).toEqual({
      id: "uni_2026-W52_0",
      trackId: "uni",
      weekId: "2026-W52",
      dayIndex: 0,
      status: "empty",
    });
  });

  it("sums up what is left for the folded panel", () => {
    expect(panelSummary(0, 0)).toBe("Nada por hacer hoy");
    expect(panelSummary(2, 0)).toBe("2 por hacer hoy");
    expect(panelSummary(1, 1)).toBe("1 por hacer hoy · 1 pendiente");
    expect(panelSummary(0, 3)).toBe("Nada por hacer hoy · 3 pendientes");
  });
});

describe("selectTodayTasks", () => {
  it("lists every task of today, checked or not, track by track in the order of the grid", () => {
    const cells = [
      cell("gym", TODAY, [todo("g1")]),
      cell("uni", TODAY, [todo("u1"), done("u2"), todo("u3")]),
      cell("uni", "2026-12-18", [todo("yesterday")]),
      cell("uni", "2026-12-20", [todo("tomorrow")]),
    ];
    const today = selectTodayTasks(cells, tracks, TODAY);
    expect(ids(today)).toEqual(["u1", "u2", "u3", "g1"]);
    expect(today[0]).toMatchObject({ track: uni, cell: cells[1], dateKey: TODAY, daysAgo: 0 });
  });

  it("leaves out archived tracks, tracks it wasn't given and the tasks on their way to another day", () => {
    const cells = [
      cell("uni", TODAY, [todo("u1"), todo("u2")]),
      cell("old", TODAY, [todo("archived")]),
      cell("gone", TODAY, [todo("unknown")]),
    ];
    const hidden = { [taskKey(cells[0].id, "u1")]: true as const };
    expect(ids(selectTodayTasks(cells, tracks, TODAY, hidden))).toEqual(["u2"]);
    expect(selectTodayTasks([cell("uni", TODAY, [])], tracks, TODAY)).toEqual([]);
  });
});

describe("selectOverdueTasks", () => {
  it("lists the unchecked tasks of the 14 days before today, and none of today's", () => {
    const cells = [
      cell("uni", TODAY, [todo("today")]),
      cell("uni", "2026-12-20", [todo("tomorrow")]),
      cell("uni", "2026-12-18", [todo("d1")]),
      cell("uni", addDays(TODAY, -OVERDUE_DAYS), [todo("d14")]),
      cell("uni", addDays(TODAY, -OVERDUE_DAYS - 1), [todo("d15")]),
    ];
    const overdue = selectOverdueTasks(cells, tracks, TODAY);
    expect(ids(overdue)).toEqual(["d1", "d14"]);
    expect(overdue.map((task) => [task.dateKey, task.daysAgo])).toEqual([
      ["2026-12-18", 1],
      ["2026-12-05", 14],
    ]);
  });

  it("leaves out checked tasks, archived tracks and the tasks on their way to another day", () => {
    const cells = [
      cell("uni", "2026-12-17", [done("checked"), todo("u1"), todo("u2")], { status: "done" }),
      cell("old", "2026-12-17", [todo("archived")]),
      cell("gone", "2026-12-17", [todo("unknown")]),
      cell("gym", "2026-12-17", [done("g1")], { status: "done" }),
    ];
    const hidden = { [taskKey(cells[0].id, "u2")]: true as const };
    expect(ids(selectOverdueTasks(cells, tracks, TODAY, hidden))).toEqual(["u1"]);
  });

  it("puts the newest day first, and within a day follows the grid and each list", () => {
    const cells = [
      cell("gym", "2026-12-10", [todo("g-old")]),
      cell("gym", "2026-12-18", [todo("g-new")]),
      cell("uni", "2026-12-10", [todo("u-old1"), todo("u-old2")]),
      cell("uni", "2026-12-18", [todo("u-new")]),
    ];
    expect(ids(selectOverdueTasks(cells, tracks, TODAY))).toEqual(["u-new", "g-new", "u-old1", "u-old2", "g-old"]);
  });

  it("counts the days across weeks", () => {
    // Monday: yesterday is the Sunday of the week before.
    const monday = "2026-12-21";
    const cells = [cell("uni", "2026-12-20", [todo("sunday")]), cell("uni", "2026-12-07", [todo("d14")])];
    expect(cells.map((c) => c.weekId)).toEqual(["2026-W51", "2026-W50"]);
    const overdue = selectOverdueTasks(cells, tracks, monday);
    expect(overdue.map((task) => [task.item.id, task.daysAgo])).toEqual([["sunday", 1], ["d14", 14]]);
    expect(formatOverdueDay(overdue[0].dateKey, monday)).toBe("Ayer");
  });

  it("counts the days across years", () => {
    const today = "2027-01-05";
    const cells = [
      cell("uni", "2027-01-04", [todo("d1")]),
      cell("uni", "2027-01-01", [todo("d4")]),
      cell("uni", "2026-12-31", [todo("d5")]),
      cell("uni", "2026-12-22", [todo("d14")]),
      cell("uni", "2026-12-21", [todo("d15")]),
    ];
    // New Year's Day is in the last ISO week of 2026.
    expect(cells.map((c) => c.weekId)).toEqual(["2027-W01", "2026-W53", "2026-W53", "2026-W52", "2026-W52"]);
    const overdue = selectOverdueTasks(cells, tracks, today);
    expect(overdue.map((task) => [task.item.id, task.daysAgo])).toEqual([["d1", 1], ["d4", 4], ["d5", 5], ["d14", 14]]);
    expect(ids(selectTodayTasks([...cells, cell("uni", today, [done("now")])], tracks, today))).toEqual(["now"]);
  });
});
