import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Track } from "@/app/lib/types";
import type { TrashedTask } from "@/app/lib/taskTrash";

// Rendered to HTML without a browser: nothing here reaches a server.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

import { ToastItem } from "@/app/components/Toaster";
import { TrashButton } from "@/app/features/task-trash/TrashButton";
import { TrashListView } from "@/app/features/task-trash/TrashList";

const NOW = Date.parse("2026-12-19T16:00:00Z");
const HOUR = 60 * 60 * 1000;

const uni: Track = {
  id: "uni",
  name: "Universidad",
  color: "#3B82F6",
  icon: "📚",
  weeklyTarget: 5,
  createdAt: 0,
  order: 0,
  config: { kind: "task-based", reflectionLevel: "none", reflectionFields: {} },
};

const entry = (id: string, text: string, fields: Partial<TrashedTask> = {}): TrashedTask => ({
  id,
  trackId: "uni",
  weekId: "2026-W51",
  dayIndex: 5,
  index: 0,
  item: { id: `t-${id}`, text, done: false },
  deletedAt: NOW,
  ...fields,
});

const view = (props: Partial<Parameters<typeof TrashListView>[0]> = {}) =>
  renderToStaticMarkup(
    <TrashListView
      entries={[]}
      checkedAt={NOW}
      restoring={{}}
      tracks={[uni]}
      tracksReady
      onRestore={() => {}}
      {...props}
    />
  );
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const buttons = (html: string) =>
  [...html.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)].map(([, tag, content]) => ({
    name: tag.match(/ aria-label="([^"]*)"/)?.[1] ?? content.replace(/<[^>]*>/g, "").trim(),
    text: content.replace(/<[^>]*>/g, "").trim(),
    disabled: / disabled=""/.test(tag),
  }));

describe("the list of deleted tasks", () => {
  it("says how long they are kept and where, also when there is none", () => {
    const html = view();
    expect(textOf(html)).toContain("Lo que borras se guarda 12 horas en este dispositivo.");
    expect(textOf(html)).toContain("No hay tareas borradas.");
    expect(buttons(html)).toEqual([]);
  });

  it("shows what each one said, its track, its day and the time it has left", () => {
    const html = view({
      entries: [
        entry("e1", "Parcial física", { deletedAt: NOW - 40 * 60 * 1000 }),
        entry("e2", "Resumen", { weekId: "2026-W49", dayIndex: 2, deletedAt: NOW - 11 * HOUR, item: { id: "r", text: "Resumen", done: true } }),
      ],
    });
    const text = textOf(html);
    expect(text).toContain("Parcial física");
    expect(text).toContain("Universidad · sábado 19 de diciembre");
    expect(text).toContain("quedan 11 h 20 min");
    expect(text).toContain("Universidad · miércoles 2 de diciembre · hecha");
    expect(text).toContain("queda 1 h");
    expect(html).not.toContain("No hay tareas borradas.");
  });

  it("each one has its own button, named after the task", () => {
    const html = view({ entries: [entry("e1", "Parcial física"), entry("e2", "Resumen")] });
    expect(buttons(html)).toEqual([
      { name: "Recuperar «Parcial física»", text: "Recuperar", disabled: false },
      { name: "Recuperar «Resumen»", text: "Recuperar", disabled: false },
    ]);
  });

  it("the one being put back says so, and can't be pressed again", () => {
    const html = view({ entries: [entry("e1", "Parcial física"), entry("e2", "Resumen")], restoring: { e2: true } });
    expect(buttons(html)).toEqual([
      { name: "Recuperar «Parcial física»", text: "Recuperar", disabled: false },
      { name: "Recuperar «Resumen»", text: "Recuperando…", disabled: true },
    ]);
  });

  it("a task whose track no longer exists says so and can't be recovered", () => {
    const html = view({ entries: [entry("e1", "Escalas", { trackId: "guitar" })] });
    expect(textOf(html)).toContain("Su track ya no existe · sábado 19 de diciembre");
    expect(buttons(html)[0].disabled).toBe(true);
  });

  it("an archived track counts as gone; one that hasn't loaded yet does not", () => {
    const archived = view({ entries: [entry("e1", "Parcial")], tracks: [{ ...uni, archivedAt: 5 }] });
    expect(buttons(archived)[0].disabled).toBe(true);
    const loading = view({ entries: [entry("e1", "Parcial")], tracks: [], tracksReady: false });
    expect(buttons(loading)[0].disabled).toBe(false);
  });

  it("writes the task's text as text", () => {
    const html = view({ entries: [entry("e1", '<img src=x onerror="alert(1)">')] });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("the header's button", () => {
  it("is not there while there is nothing to recover", () => {
    expect(renderToStaticMarkup(<TrashButton />)).toBe("");
  });
});

describe("a toast with something to do about it", () => {
  const toast = { id: "t1", kind: "success" as const, message: "Borraste «Resumen».", grouped: [], duration: 8000, raisedAt: NOW };

  it("has a button for it, before the one that closes it", () => {
    const html = renderToStaticMarkup(
      <ToastItem toast={{ ...toast, action: { label: "Deshacer", run: () => {} } }} onDismiss={() => {}} />
    );
    expect(buttons(html).map((b) => b.name)).toEqual(["Deshacer", "Cerrar notificación"]);
  });

  it("has only the one that closes it otherwise", () => {
    const html = renderToStaticMarkup(<ToastItem toast={toast} onDismiss={() => {}} />);
    expect(buttons(html).map((b) => b.name)).toEqual(["Cerrar notificación"]);
  });
});
