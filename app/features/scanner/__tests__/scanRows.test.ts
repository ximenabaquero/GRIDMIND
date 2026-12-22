import { describe, expect, it } from "vitest";
import type { Item } from "@/app/lib/types";
import { appendItems, groupByCell, isRowComplete, toScanRows } from "@/app/features/scanner/scanRows";
import type { ScanRow } from "@/app/features/scanner/scanRows";
import {
  addedTasksMessage,
  foundTasksMessage,
  nothingNewMessage,
  partialSaveMessage,
  reopenedCellsMessage,
} from "@/app/features/scanner/scanMessages";

const NOW = 1_700_000_000_000;
const row = (id: string, changes: Partial<ScanRow> = {}): ScanRow => ({
  id,
  include: true,
  text: `Tarea ${id}`,
  trackId: "uni",
  date: "2026-12-19",
  done: false,
  ...changes,
});

describe("toScanRows", () => {
  it("includes every task, each with its own id", () => {
    const task = { text: "a", trackId: "uni", date: "2026-12-19", done: true };
    const rows = toScanRows([task, task], new Map());
    expect(rows[0]).toMatchObject({ ...task, include: true });
    expect(rows[0].id).not.toBe(rows[1].id);
  });
});

describe("isRowComplete", () => {
  it("needs a text and a real date", () => {
    expect(isRowComplete(row("1"))).toBe(true);
    expect(isRowComplete(row("1", { text: "  " }))).toBe(false);
    expect(isRowComplete(row("1", { date: "" }))).toBe(false);
    expect(isRowComplete(row("1", { date: "0002-12-19" }))).toBe(false);
  });
});

describe("groupByCell", () => {
  it("puts the tasks of the same track and day together, in order, and the rest apart", () => {
    const cells = groupByCell(
      [
        row("1"),
        row("2", { trackId: "gym" }),
        row("3", { done: true, text: "  Con\nespacios " }),
        row("4", { date: "2026-12-21" }),
        row("5", { date: "2027-01-01" }),
      ],
      NOW
    );
    expect(cells.map((c) => [c.cellId, c.items.map((i) => i.id)])).toEqual([
      ["uni_2026-W51_5", ["1", "3"]],
      ["gym_2026-W51_5", ["2"]],
      ["uni_2026-W52_0", ["4"]],
      ["uni_2026-W53_4", ["5"]],
    ]);
    expect(cells[0]).toMatchObject({ trackId: "uni", weekId: "2026-W51", dayIndex: 5 });
    expect(cells[0].items).toEqual([
      { id: "1", text: "Tarea 1", done: false },
      { id: "3", text: "Con espacios", done: true, completedAt: NOW },
    ]);
  });
});

describe("appendItems", () => {
  const stored: Item[] = [
    { id: "a", text: "Vieja", done: true, completedAt: 5 },
    { id: "b", text: "Otra", done: false },
  ];
  const added: Item[] = [{ id: "n", text: "Nueva", done: false }];

  it("adds at the end and keeps what was stored untouched", () => {
    expect(appendItems(stored, added)).toEqual([...stored, ...added]);
    expect(stored).toHaveLength(2);
    expect(appendItems(undefined, added)).toEqual(added);
    expect(appendItems([], added)).toEqual(added);
  });

  it("an item that is already stored isn't added twice: it takes its latest text", () => {
    const fixed = { ...added[0], text: "Nueva corregida" };
    expect(appendItems([...stored, ...added], [fixed])).toEqual([...stored, fixed]);
  });
});

describe("messages", () => {
  it("agree in number", () => {
    expect([addedTasksMessage(1), addedTasksMessage(3)]).toEqual(["Se agregó 1 tarea", "Se agregaron 3 tareas"]);
    expect([foundTasksMessage(1), foundTasksMessage(2)]).toEqual(["Se encontró 1 tarea.", "Se encontraron 2 tareas."]);
    expect(foundTasksMessage(0)).toMatch(/^No se encontraron tareas/);
    expect(partialSaveMessage(1, 2)).toMatch(/^Se agregó 1 tarea, pero faltan 2, que no se pudieron guardar\./);
    expect(partialSaveMessage(2, 1)).toMatch(/^Se agregaron 2 tareas, pero falta 1, que no se pudo guardar\./);
    expect(reopenedCellsMessage(0)).toBe("");
    expect(reopenedCellsMessage(1)).toMatch(/^1 casilla que ya estaba hecha/);
    expect(reopenedCellsMessage(2)).toMatch(/^2 casillas que ya estaban hechas/);
  });

  it("say how many of the tasks found were already there", () => {
    expect(foundTasksMessage(5, 0)).toBe("Se encontraron 5 tareas.");
    expect(foundTasksMessage(5, 1)).toBe("Se encontraron 5 tareas. 1 ya existe ese día y viene desmarcada.");
    expect(foundTasksMessage(5, 2)).toBe("Se encontraron 5 tareas. 2 ya existen y vienen desmarcadas.");
    expect(foundTasksMessage(1, 0)).toBe("Se encontró 1 tarea.");
  });

  it("say so when there is nothing new to add", () => {
    expect(foundTasksMessage(1, 1)).toBe("Se encontró 1 tarea, pero ya existe ese día.");
    expect(foundTasksMessage(3, 3)).toBe("Se encontraron 3 tareas, pero las 3 ya existen.");
    expect(nothingNewMessage(1)).toMatch(/^Esta tarea ya existe ese día\./);
    expect(nothingNewMessage(3)).toMatch(/^Todas ya existen\./);
  });
});
