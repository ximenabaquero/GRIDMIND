import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { RepeatRule, Track } from "@/app/lib/types";

// The section saves through the track store, which talks to Supabase: not here.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const { RepeatForm } = await import("@/app/features/tasks/RepeatForm");
const { RepeatSection } = await import("@/app/features/tasks/RepeatSection");

const rule = (over: Partial<RepeatRule>): RepeatRule => ({
  id: "r1",
  text: "Repasar apuntes",
  days: [0, 1, 2, 3, 4],
  start: "2026-12-21",
  ...over,
});

const track = (repeats?: RepeatRule[], kind: "task-based" | "session-based" = "task-based"): Track => ({
  id: "uni",
  name: "Universidad",
  color: "#8B5CF6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind, reflectionLevel: "none", reflectionFields: {}, ...(repeats ? { repeats } : {}) },
});

/** The text a screen shows, without the tags. */
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("RepeatSection", () => {
  it("lists each rule with its days in words, and how to change and stop it", () => {
    const html = renderToStaticMarkup(
      <RepeatSection track={track([rule({}), rule({ id: "r2", text: "Taller de cálculo", days: [0] })])} />
    );
    expect(textOf(html)).toContain("En bucle");
    expect(textOf(html)).toContain("Repasar apuntes lun a vie");
    expect(textOf(html)).toContain("Taller de cálculo cada lunes");
    expect(html).toContain('aria-label="Cambiar la tarea en bucle «Repasar apuntes»"');
    expect(html).toContain('aria-label="Detener la tarea en bucle «Taller de cálculo»"');
    expect(html.match(/data-repeat-rule=/g)).toHaveLength(2);
    expect(textOf(html)).toContain("+ tarea en bucle");
    // The two icons say what they do to a mouse too.
    expect(html.match(/title="Cambiar"/g)).toHaveLength(2);
    expect(html.match(/title="Detener bucle"/g)).toHaveLength(2);
  });

  it("says what it is for while the track has none", () => {
    const html = renderToStaticMarkup(<RepeatSection track={track()} />);
    // One line while it is empty: what they are is said by the button itself.
    expect(html).toContain('title="Tareas que vuelven solas cada semana, los días que elijas."');
    expect(html).not.toContain("data-repeat-rule=");
    expect(textOf(html)).toContain("+ tarea en bucle");
  });

  it("has a name for screen readers", () => {
    const html = renderToStaticMarkup(<RepeatSection track={track()} />);
    expect(html).toContain('<section aria-label="Tareas en bucle"');
  });

  it("shows no rules for a track without checklists, whatever its config says", () => {
    const html = renderToStaticMarkup(<RepeatSection track={track([rule({})], "session-based")} />);
    expect(html).not.toContain("data-repeat-rule=");
  });
});

describe("RepeatForm", () => {
  const form = (text: string, days: number[]) =>
    renderToStaticMarkup(
      <RepeatForm title="Nueva tarea en bucle" initial={{ text, days }} onSave={async () => true} onCancel={() => {}} />
    );

  it("has a button per day, named in full, pressed for the days of the rule", () => {
    const html = form("Repasar apuntes", [0, 2]);
    const pressed = [...html.matchAll(/aria-pressed="(true|false)" aria-label="([^"]+)"/g)].map((m) => `${m[2]}:${m[1]}`);
    expect(pressed).toEqual([
      "lunes:true",
      "martes:false",
      "miércoles:true",
      "jueves:false",
      "viernes:false",
      "sábado:false",
      "domingo:false",
    ]);
    expect(textOf(html)).toContain("L M X J V S D");
    expect(textOf(html)).toContain("Todos los días");
    expect(textOf(html)).toContain("Lun a vie");
  });

  it("can't be saved without a text or without days", () => {
    const saveButton = (html: string) => /<button[^>]*>Guardar<\/button>/.exec(html)?.[0] ?? "";
    expect(saveButton(form("Repasar apuntes", [0]))).not.toContain("disabled");
    expect(saveButton(form("   ", [0]))).toContain("disabled");
    expect(saveButton(form("Repasar apuntes", []))).toContain("disabled");
  });

  it("offers to stop the loop when it changes one that exists, not for a new one", () => {
    const changing = renderToStaticMarkup(
      <RepeatForm
        title="Cambiar «Repasar apuntes»"
        initial={{ text: "Repasar apuntes", days: [0] }}
        onSave={async () => true}
        onCancel={() => {}}
        onStop={() => {}}
      />
    );
    expect(changing).toMatch(/<button[^>]*data-repeat-stop[^>]*>Detener bucle<\/button>/);
    // After the two answers of the form, so «Cancelar» is not taken for it.
    expect(textOf(changing)).toContain("Guardar Cancelar Detener bucle");
    expect(form("Repasar apuntes", [0])).not.toContain("data-repeat-stop");
    expect(textOf(form("Repasar apuntes", [0]))).not.toContain("Detener");
  });

  it("says what the fields are for", () => {
    const html = form("", [0]);
    expect(html).toContain('role="group" aria-label="Nueva tarea en bucle"');
    expect(html).toContain('aria-label="Tarea que se repite"');
    expect(html).toContain('aria-label="Días en que se repite"');
  });
});
