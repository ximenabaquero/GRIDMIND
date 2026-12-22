import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Track } from "@/app/lib/types";
import { ScanTaskRow } from "@/app/features/scanner/ScanTaskRow";
import type { ScanRow } from "@/app/features/scanner/scanRows";

const track: Track = {
  id: "uni", name: "Universidad", color: "#3B82F6", icon: "📚", weeklyTarget: 5, createdAt: 0, order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};
const row: ScanRow = { id: "1", include: true, text: "Leer cap. 6", trackId: "uni", date: "2026-12-19", done: false };

/** The accessible names of the row's controls, in order. */
const names = (changes: Partial<ScanRow> = {}) => {
  const html = renderToStaticMarkup(
    <ScanTaskRow row={{ ...row, ...changes }} number={2} tracks={[track]} onChange={() => {}} />
  );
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
});
