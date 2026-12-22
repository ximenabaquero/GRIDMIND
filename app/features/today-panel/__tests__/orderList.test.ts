import { describe, expect, it } from "vitest";
import type { Cell, Item, Track } from "@/app/lib/types";
import { MAX_ORDER_TASKS } from "@/app/features/today-panel/orderDay/orderPayload";
import { applyOrder, buildOrderTasks, tasksToDo } from "@/app/features/today-panel/orderList";
import { gridDayOf, selectOverdueTasks, selectTodayTasks, taskKey } from "@/app/features/today-panel/panelTasks";

const track = (id: string, name: string, order: number): Track => ({
  id,
  name,
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
});
const tracks = [track("uni", "Universidad", 0), track("gym", "Gym", 1)];
const item = (id: string, isDone = false): Item => ({ id, text: `Tarea ${id}`, done: isDone });

function cell(trackId: string, dateKey: string, items: Item[]): Cell {
  const { weekId, dayIndex } = gridDayOf(dateKey);
  return {
    id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex, status: "in-progress", items,
    reflection: { notes: "una nota privada" },
  };
}

const TODAY = "2026-12-19";
/** The tasks to do of some cells, as the panel gets them. */
const toDoOf = (cells: Cell[]) =>
  tasksToDo(selectTodayTasks(cells, tracks, TODAY), selectOverdueTasks(cells, tracks, TODAY));

const cells = [
  cell("uni", "2026-12-10", [item("old")]),
  cell("gym", TODAY, [item("g1")]),
  cell("uni", TODAY, [item("u1"), item("u-done", true), item("u2")]),
  cell("uni", "2026-12-18", [item("yesterday"), item("y-done", true)]),
];
const key = (trackId: string, dateKey: string, itemId: string) => taskKey(cell(trackId, dateKey, []).id, itemId);

describe("buildOrderTasks", () => {
  it("sends only the unchecked tasks: today's first, then the pending ones from the newest day", () => {
    const sent = buildOrderTasks(toDoOf(cells));
    expect(sent).toEqual([
      { id: "uni_2026-W51_5:u1", text: "Tarea u1", track: "Universidad", overdue: false },
      { id: "uni_2026-W51_5:u2", text: "Tarea u2", track: "Universidad", overdue: false },
      { id: "gym_2026-W51_5:g1", text: "Tarea g1", track: "Gym", overdue: false },
      { id: "uni_2026-W51_4:yesterday", text: "Tarea yesterday", track: "Universidad", overdue: true },
      { id: "uni_2026-W50_3:old", text: "Tarea old", track: "Universidad", overdue: true },
    ]);
    // Nothing else leaves: no dates, notes or checked tasks.
    expect(JSON.stringify(sent)).not.toMatch(/done|nota|2026-12|completedAt/);
    expect(new Set(sent.map((task) => task.id)).size).toBe(sent.length);
  });

  it("stops at the most tasks one request orders, keeping today's", () => {
    const many = [
      cell("uni", TODAY, Array.from({ length: 4 }, (_, i) => item(`t${i}`))),
      cell("uni", "2026-12-18", Array.from({ length: 20 }, (_, i) => item(`y${i}`))),
      cell("uni", "2026-12-17", [item("older")]),
    ];
    const toDo = toDoOf(many);
    expect(toDo).toHaveLength(25);
    const sent = buildOrderTasks(toDo);
    expect(sent).toHaveLength(MAX_ORDER_TASKS);
    expect(sent.slice(0, 4).map((task) => task.overdue)).toEqual([false, false, false, false]);
    expect(sent.at(-1)?.id).toBe("uni_2026-W51_4:y10");
  });

  it("sends nothing when there is nothing to do", () => {
    expect(buildOrderTasks(toDoOf([cell("uni", TODAY, [item("a", true)])]))).toEqual([]);
  });
});

describe("applyOrder", () => {
  const result = {
    ordered: [
      { id: key("uni", "2026-12-18", "yesterday"), reason: "Está atrasada y es corta." },
      { id: key("uni", TODAY, "u2"), reason: "" },
      { id: key("gym", TODAY, "g1"), reason: "Te da impulso." },
    ],
  };
  const idsOf = (tasks: { item: Item }[]) => tasks.map((task) => task.item.id);

  it("lists the tasks in the suggested order, and the ones without a place at the end", () => {
    const { ordered, rest } = applyOrder(result, toDoOf(cells));
    expect(ordered.map(({ task, reason }) => [task.item.id, reason])).toEqual([
      ["yesterday", "Está atrasada y es corta."],
      ["u2", ""],
      ["g1", "Te da impulso."],
    ]);
    // Left out of the answer: as the panel lists them.
    expect(idsOf(rest)).toEqual(["u1", "old"]);
  });

  it("drops a task that was checked, deleted or moved since, without asking again", () => {
    const later = [
      // "u2" was checked, and "yesterday" was moved to today: another cell, another key.
      cell("uni", TODAY, [item("u1"), item("u2", true), item("yesterday")]),
      // "g1" was deleted.
      cell("gym", TODAY, []),
      cell("uni", "2026-12-18", []),
      cell("uni", "2026-12-10", [item("old")]),
    ];
    const { ordered, rest } = applyOrder(result, toDoOf(later));
    expect(ordered).toEqual([]);
    expect(idsOf(rest)).toEqual(["u1", "yesterday", "old"]);
  });

  it("keeps a task that was only renamed, with its new text", () => {
    const renamed = cells.map((c) =>
      c.id === "gym_2026-W51_5" ? { ...c, items: [{ ...item("g1"), text: "Piernas" }] } : c
    );
    const { ordered } = applyOrder(result, toDoOf(renamed));
    expect(ordered.map(({ task }) => task.item.text)).toEqual(["Tarea yesterday", "Tarea u2", "Piernas"]);
  });
});
