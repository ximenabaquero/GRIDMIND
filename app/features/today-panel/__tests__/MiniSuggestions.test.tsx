import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Cell, Track } from "@/app/lib/types";
import { MiniSuggestions } from "@/app/features/today-panel/MiniSuggestions";
import type { RescheduleSuggestion, Suggestion } from "@/app/features/today-panel/suggestions";

// Rendered to HTML without a browser: nothing is saved here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const TODAY = "2026-12-19";
const gym: Track = {
  id: "gym",
  name: "Gym",
  color: "#10B981",
  icon: "💪",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};
const late: Cell = {
  id: "gym_2026-W51_3",
  trackId: "gym",
  weekId: "2026-W51",
  dayIndex: 3,
  status: "in-progress",
  items: [{ id: "a", text: "Abdomen", done: false }],
};
const move: RescheduleSuggestion = {
  kind: "reschedule",
  track: gym,
  tasks: [{ item: late.items![0], cell: late, track: gym, dateKey: "2026-12-17", daysAgo: 2 }],
  toDate: "2026-12-20",
};
const streak: Suggestion = { kind: "streak", track: gym, weeks: 3 };

const render = (suggestions: Suggestion[], rescheduling = false) =>
  renderToStaticMarkup(
    <MiniSuggestions suggestions={suggestions} cells={{ [late.id]: late }} todayKey={TODAY} rescheduling={rescheduling} />
  );
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const buttons = (html: string) => [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs, content]) => ({ attrs, content }));

describe("MiniSuggestions", () => {
  it("renders nothing without suggestions", () => {
    expect(render([])).toBe("");
  });

  it("says each suggestion with its button, and that no AI is behind them", () => {
    const html = render([move, streak]);
    expect(html).toContain('data-panel-part="suggestions"');
    expect(text(html)).toBe(
      "Sugerencias Sin IA 💪 Gym : 1 tarea atrasada. Su próximo día libre es mañana. Pasarla a mañana " +
        "💪 Gym : completa hoy o se corta tu racha de 3 semanas. Abrir hoy"
    );
    expect(html.match(/data-suggestion="[a-z]+"/g)).toEqual(['data-suggestion="reschedule"', 'data-suggestion="streak"']);
    expect(html).toContain("border-left-color:#10B981");
  });

  it("names each button by what it does, described by the sentence next to it", () => {
    const html = render([move, streak]);
    const found = buttons(html);
    expect(found.map((b) => b.content)).toEqual(["Pasarla a mañana", "Abrir hoy"]);
    for (const { attrs } of found) {
      expect(attrs).toContain('type="button"');
      expect(attrs).not.toContain('disabled=""');
      const describedBy = attrs.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeTruthy();
      expect(html).toContain(`<p id="${describedBy}"`);
    }
    // A comfortable size to tap.
    expect(found[0].attrs).toContain("pointer-coarse:h-10");
  });

  it("while the tasks are on their way the move can't be asked for again; the rest still can", () => {
    const [moving, open] = buttons(render([move, streak], true));
    expect(moving.content).toBe("Moviendo…");
    expect(moving.attrs).toContain('disabled=""');
    expect(moving.attrs).toContain('aria-busy="true"');
    expect(open.content).toBe("Abrir hoy");
    expect(open.attrs).not.toContain('disabled=""');
  });
});
