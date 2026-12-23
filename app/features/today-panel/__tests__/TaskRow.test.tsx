import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Item, Track } from "@/app/lib/types";
import { TaskRow } from "@/app/features/today-panel/TaskRow";
import { addDays, gridDayOf } from "@/app/features/today-panel/panelTasks";
import type { PanelTask } from "@/app/features/today-panel/panelTasks";

// Rendered to HTML without a browser: nothing is saved here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const TODAY = "2026-12-19";
const track: Track = {
  id: "uni",
  name: "Universidad",
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};

function task(daysAgo: number, item: Partial<Item> = {}): PanelTask {
  const dateKey = addDays(TODAY, -daysAgo);
  const { weekId, dayIndex } = gridDayOf(dateKey);
  const full: Item = { id: "1", text: "Parcial física", done: false, ...item };
  const cell = { id: `uni_${weekId}_${dayIndex}`, trackId: "uni", weekId, dayIndex, status: "in-progress" as const, items: [full] };
  return { item: full, cell, track, dateKey, daysAgo };
}

const render = (row: PanelTask, order?: { position: number; reason: string }) =>
  renderToStaticMarkup(<TaskRow task={row} todayKey={TODAY} onMove={() => {}} order={order} />);

const attr = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
/** The accessible name of each button: its aria-label or its text. */
const buttonNames = (html: string) =>
  [...html.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)].map(
    ([, tag, content]) => attr(tag, "aria-label") ?? content.replace(/<[^>]*>/g, "").trim()
  );

describe("TaskRow", () => {
  it("a task of today: check it, take it to tomorrow, edit it and delete it, each button saying to which task", () => {
    const html = render(task(0));
    expect(buttonNames(html)).toEqual([
      "Marcar como hecha: Parcial física",
      "Mover «Parcial física» a mañana",
      "Adjuntar archivos a «Parcial física»",
      "Editar «Parcial física»",
      "Borrar «Parcial física»",
    ]);
    // Its track: the icon for the eyes, the name for a screen reader, the color on its edge.
    expect(html).toContain("📚");
    expect(html).toContain('<span class="sr-only">Universidad:</span>');
    expect(html).toContain("border-left-color:#3B82F6");
    // It is already in today, and only a task of a day before is dragged to the grid.
    expect(html).toContain('draggable="false"');
    expect(html).not.toContain("Ayer");
  });

  it("a checked task of today can be unchecked, and has nothing to do tomorrow", () => {
    const html = render(task(0, { done: true }));
    expect(buttonNames(html)).toEqual([
      "Desmarcar: Parcial física",
      "Adjuntar archivos a «Parcial física»",
      "Editar «Parcial física»",
      "Borrar «Parcial física»",
    ]);
    expect(html).toContain("line-through");
  });

  it("a pending task: also to today, with the day it was for, and it can be dragged", () => {
    const html = render(task(1));
    expect(buttonNames(html)).toEqual([
      "Marcar como hecha: Parcial física",
      "Mover «Parcial física» a hoy",
      "Mover «Parcial física» a mañana",
      "Adjuntar archivos a «Parcial física»",
      "Editar «Parcial física»",
      "Borrar «Parcial física»",
    ]);
    expect(html).toContain('draggable="true"');
    expect(html).toContain(">Ayer<");
    expect(render(task(5))).toContain(">Lun 14<");
  });

  it("in a suggested order: its number, and the reason only when there is one", () => {
    const withReason = render(task(1), { position: 2, reason: "Está atrasada y es corta." });
    expect(withReason).toMatch(/data-order-position="true"[^>]*>2</);
    expect(withReason).toMatch(/data-order-reason="true"[^>]*>Está atrasada y es corta\.</);
    // It can still be checked.
    expect(buttonNames(withReason)[0]).toBe("Marcar como hecha: Parcial física");

    const withoutReason = render(task(0), { position: 1, reason: "" });
    expect(withoutReason).toMatch(/data-order-position="true"[^>]*>1</);
    expect(withoutReason).not.toContain("data-order-reason");
    expect(render(task(0))).not.toContain("data-order-position");
  });
});
