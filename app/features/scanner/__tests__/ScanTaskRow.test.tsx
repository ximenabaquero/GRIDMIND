import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Track } from "@/app/lib/types";
import { ScanTaskRow } from "@/app/features/scanner/ScanTaskRow";
import { indexStoredTasks } from "@/app/features/scanner/duplicates";
import { isRepeated, toScanRows } from "@/app/features/scanner/scanRows";
import type { ScanRow } from "@/app/features/scanner/scanRows";

const track: Track = {
  id: "uni", name: "Universidad", color: "#3B82F6", icon: "📚", weeklyTarget: 5, createdAt: 0, order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};
const row: ScanRow = { id: "1", include: true, text: "Leer cap. 6", trackId: "uni", date: "2026-12-19", done: false };

const render = (changes: Partial<ScanRow> = {}, repeated = false) =>
  renderToStaticMarkup(
    <ScanTaskRow row={{ ...row, ...changes }} number={2} tracks={[track]} repeated={repeated} onChange={() => {}} />
  );

/** The accessible names of the row's controls, in order. */
const names = (changes: Partial<ScanRow> = {}) => {
  const html = render(changes);
  return [...html.matchAll(/<(?:input|textarea|button|select)[^>]*>/g)].map(([tag]) => tag.match(/aria-label="([^"]*)"/)?.[1]);
};

describe("ScanTaskRow", () => {
  it("every control says what it does and to which task", () => {
    expect(names()).toEqual([
      "Incluir: Leer cap. 6",
      "Texto de la tarea 2",
      "Marcar como hecha: Leer cap. 6",
      "Track de la tarea 2",
      "Fecha de la tarea 2",
    ]);
    expect(names({ done: true })[2]).toBe("Desmarcar: Leer cap. 6");
  });

  it("a task without text is named by its number", () => {
    expect(names({ text: " " })[0]).toBe("Incluir: tarea 2");
  });

  it("a repeated task says so, and its checkbox announces it", () => {
    const html = render({ include: false }, true);
    const noteId = html.match(/<p id="([^"]+)"[^>]*>Ya existe ese día<\/p>/)?.[1];
    expect(noteId).toBeTruthy();
    expect(html.match(/<input[^>]*type="checkbox"[^>]*>/)?.[0]).toContain(`aria-describedby="${noteId}"`);
    // The user may include it all the same: the note stays.
    expect(render({ include: true }, true)).toContain("Ya existe ese día");
  });

  it("a task that isn't repeated has no note", () => {
    const html = render({ include: false });
    expect(html).not.toContain("Ya existe");
    expect(html).not.toContain("aria-describedby");
  });

  it("the fields of a task left out fade, but not the note that says why", () => {
    const html = render({ include: false }, true);
    // Opacity reaches everything inside: neither the note nor the row around it has it.
    expect(html.match(/<li[^>]*>/)?.[0]).not.toContain("opacity");
    expect(html.match(/<p[^>]*>Ya existe/)?.[0]).not.toContain("opacity");
    expect(html.match(/opacity-50/g)).toHaveLength(2);
    expect(render({ include: true }, true)).not.toContain("opacity-50");
  });

  it("in a list, only the tasks their day already has carry the note", () => {
    const stored = indexStoredTasks([
      {
        id: "uni_2026-W51_5", trackId: "uni", weekId: "2026-W51", dayIndex: 5, status: "in-progress",
        items: [{ id: "a", text: "Leer cap. 6", done: false }],
      },
    ]);
    const tasks = [
      { ...row, text: "LEER  CAP. 6" },
      { ...row, text: "Leer cap. 7" },
      { ...row, text: "Leer cap. 6", date: "2026-12-20" },
    ];
    const notes = toScanRows(tasks, stored).map((r, i) =>
      renderToStaticMarkup(
        <ScanTaskRow row={r} number={i + 1} tracks={[track]} repeated={isRepeated(r, stored)} onChange={() => {}} />
      ).includes("Ya existe ese día")
    );
    expect(notes).toEqual([true, false, false]);
  });
});
