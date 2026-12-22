import { describe, expect, it } from "vitest";
import type { Cell, Item } from "@/app/lib/types";
import { hasStoredTask, indexStoredTasks, normalizeTaskText } from "@/app/features/scanner/duplicates";
import { isRepeated, toScanRows } from "@/app/features/scanner/scanRows";
import type { ScannedTask } from "@/app/features/scanner/scannedTasks";

const cell = (id: string, items?: Item[]): Cell => {
  const [trackId, weekId, dayIndex] = id.split("_");
  return { id, trackId, weekId, dayIndex: Number(dayIndex), status: "in-progress", items };
};
const pending = (text: string): Item => ({ id: text, text, done: false });
const task = (text: string, changes: Partial<ScannedTask> = {}): ScannedTask => ({
  text, trackId: "uni", date: "2026-12-19", done: false, ...changes,
});

// 2026-12-19 is the Saturday of 2026-W51.
const stored = indexStoredTasks([
  cell("uni_2026-W51_5", [
    pending("Leer capítulo 6"),
    { id: "done", text: "Ejercicios 1-10", done: true, completedAt: 5 },
    pending("Comprar uvas de a\u00f1o nuevo"),
    pending("   "),
  ]),
  cell("gym_2026-W51_5", [pending("Pierna")]),
  cell("uni_2026-W51_6"),
]);

describe("normalizeTaskText", () => {
  it("ignores case, accents and extra spaces", () => {
    expect(normalizeTaskText("  LEER   Capítulo\t6 \n")).toBe("leer capitulo 6");
    expect(normalizeTaskText("Pingüino")).toBe("pinguino");
    expect(normalizeTaskText("ÁÉÍÓÚ àèìòù âêîôû ÄËÏÖÜ")).toBe("aeiou aeiou aeiou aeiou");
  });

  it("reads an accent the same whether it is one character or a letter and its mark", () => {
    expect(normalizeTaskText("Cancio\u0301n")).toBe(normalizeTaskText("Canci\u00f3n"));
    expect(normalizeTaskText("Cancio\u0301n")).toBe("cancion");
  });

  it("keeps the ñ, which is another letter: «año» isn't «ano»", () => {
    expect(normalizeTaskText("A\u00d1O")).toBe("a\u00f1o");
    expect(normalizeTaskText("an\u0303o")).toBe("a\u00f1o");
    expect(normalizeTaskText("a\u00f1o")).not.toBe(normalizeTaskText("ano"));
    expect(normalizeTaskText("Ñandú")).toBe("\u00f1andu");
    expect(normalizeTaskText("Fa\u00e7ade")).toBe("fa\u00e7ade");
  });
});

describe("indexStoredTasks", () => {
  it("keeps the cells that have tasks with text", () => {
    expect([...stored.keys()]).toEqual(["uni_2026-W51_5", "gym_2026-W51_5"]);
    expect(stored.get("uni_2026-W51_5")?.size).toBe(3);
    expect(hasStoredTask(stored, "uni_2026-W51_5", "  ")).toBe(false);
  });
});

describe("isRepeated", () => {
  it("a task is repeated when its track has it that day, however it is written", () => {
    expect(isRepeated(task("Leer capítulo 6"), stored)).toBe(true);
    expect(isRepeated(task("  leer   CAPITULO 6 "), stored)).toBe(true);
    expect(isRepeated(task("Leer capítulo 7"), stored)).toBe(false);
    expect(isRepeated(task("Comprar uvas de ano nuevo"), stored)).toBe(false);
    expect(isRepeated(task("pierna", { trackId: "gym" }), stored)).toBe(true);
  });

  it("the same text on another day or in another track isn't", () => {
    expect(isRepeated(task("Leer capítulo 6", { date: "2026-12-20" }), stored)).toBe(false);
    expect(isRepeated(task("Leer capítulo 6", { date: "2026-12-12" }), stored)).toBe(false);
    expect(isRepeated(task("Leer capítulo 6", { trackId: "gym" }), stored)).toBe(false);
    expect(isRepeated(task("Pierna"), stored)).toBe(false);
  });

  it("doesn't look at whether either of them is done", () => {
    expect(isRepeated(task("Ejercicios 1-10"), stored)).toBe(true);
    expect(isRepeated(task("Leer capítulo 6", { done: true }), stored)).toBe(true);
  });

  it("follows what the row says now: its text, its track and its day", () => {
    const [row] = toScanRows([task("Leer capítulo 6")], stored);
    expect(isRepeated(row, stored)).toBe(true);
    expect(isRepeated({ ...row, date: "2026-12-20" }, stored)).toBe(false);
    expect(isRepeated({ ...row, trackId: "gym" }, stored)).toBe(false);
    expect(isRepeated({ ...row, text: "Leer capítulo 6 y 7" }, stored)).toBe(false);
    expect(isRepeated({ ...row, trackId: "gym", text: "PIERNA" }, stored)).toBe(true);
  });

  it("nothing is repeated without a text, without a real date, or in a week that wasn't read", () => {
    expect(isRepeated(task("   "), stored)).toBe(false);
    expect(isRepeated(task("Leer capítulo 6", { date: "" }), stored)).toBe(false);
    expect(isRepeated(task("Leer capítulo 6", { date: "2026-02-31" }), stored)).toBe(false);
    expect(isRepeated(task("Leer capítulo 6", { date: "2027-03-06" }), stored)).toBe(false);
  });

  it("nor when the stored tasks couldn't be read", () => {
    expect(isRepeated(task("Leer capítulo 6"), null)).toBe(false);
  });
});

describe("toScanRows", () => {
  const tasks = [
    task("LEER CAPITULO 6"),
    task("Repasar apuntes"),
    task("pierna", { trackId: "gym" }),
    task("Pierna"),
    task("Leer capítulo 6", { date: "2026-12-20" }),
  ];

  it("the repeated tasks start left out, and the others included", () => {
    expect(toScanRows(tasks, stored).map((row) => row.include)).toEqual([false, true, false, true, true]);
  });

  it("they are all included when the stored tasks couldn't be read", () => {
    expect(toScanRows(tasks, null).map((row) => row.include)).toEqual([true, true, true, true, true]);
  });
});
