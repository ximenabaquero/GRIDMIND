import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DayModal } from "@/app/features/calendar/DayModal";
import { TrackTasksModal } from "@/app/features/tasks/TrackTasksModal";
import { TrackForm } from "@/app/features/tracks/TrackForm";
import type { Cell, Track } from "@/app/lib/types";

const WEEK = "2026-W51";
const { track, cell } = vi.hoisted(() => {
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
  const cell: Cell = {
    id: "uni_2026-W51_2",
    trackId: "uni",
    weekId: "2026-W51",
    dayIndex: 2,
    status: "in-progress",
    items: [
      { id: "1", text: "Parcial física", done: false },
      { id: "2", text: "Resumen clase", done: true },
    ],
  };
  return { track, cell };
});

// Rendered to HTML without a browser: the stores only have to hold this data.
vi.mock("@/app/store/trackStore", () => ({
  useTrackStore: (select?: (state: { tracks: Track[] }) => unknown) => {
    const state = { tracks: [track] };
    return select ? select(state) : state;
  },
}));
vi.mock("@/app/store/gridStore", () => ({ useGridStore: () => ({ cells: { [cell.id]: cell } }) }));
vi.mock("@/app/store/uiStore", () => ({ useUIStore: () => ({}) }));
// The files of a task ask the server with the session: nothing here reaches it.
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const attr = (tag: string, name: string) => tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

/** The accessible name of each button: its aria-label or its text. */
function buttonNames(html: string): string[] {
  return [...html.matchAll(/(<button[^>]*>)(.*?)<\/button>/g)].map(
    ([, tag, content]) => attr(tag, "aria-label") ?? content.replace(/<[^>]*>/g, "").trim()
  );
}

/** A name a screen reader can read: with letters, not just "✕" or nothing. */
const isReadable = (name: string) => /\p{L}{2,}/u.test(name);

/** Text fields and selects without an aria-label or a <label> of their own. */
function unnamedFields(html: string): string[] {
  const wrapped = html.replace(/<label[^>]*>(?:(?!<\/label>).)*<\/label>/g, "");
  return [...wrapped.matchAll(/<(?:input|select|textarea)[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !attr(tag, "aria-label") && !html.includes(`for="${attr(tag, "id")}"`));
}

const views = {
  DayModal: () =>
    renderToStaticMarkup(
      <DayModal
        dateKey="2026-12-16"
        dayTasks={cell.items!.map((task) => ({ task, cell, track }))}
        dayStatuses={[]}
        onClose={() => {}}
      />
    ),
  TrackTasksModal: () => renderToStaticMarkup(<TrackTasksModal track={track} weekId={WEEK} />),
  "TrackForm (new)": () => renderToStaticMarkup(<TrackForm />),
  "TrackForm (session track)": () =>
    renderToStaticMarkup(
      <TrackForm
        existing={{ ...track, config: { kind: "session-based", reflectionLevel: "none", reflectionFields: {} } }}
      />
    ),
};

describe("accessible names", () => {
  it.each(Object.entries(views))("%s: every button and field has one", (_, render) => {
    const html = render();
    const names = buttonNames(html);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !isReadable(name))).toEqual([]);
    expect(unnamedFields(html)).toEqual([]);
  });

  it.each(["DayModal", "TrackTasksModal"] as const)("%s: a task's buttons say what they do and to which task", (view) => {
    const names = buttonNames(views[view]());
    expect(names).toContain("Marcar como hecha: Parcial física");
    expect(names).toContain("Desmarcar: Resumen clase");
    expect(names).toContain("Borrar «Parcial física»");
  });

  it("TrackTasksModal: a task can be put en bucle, and the ones en bucle are listed", () => {
    const names = buttonNames(views.TrackTasksModal());
    expect(names).toContain("Repetir «Parcial física»");
    expect(names).toContain("Repetir «Resumen clase»");
    expect(names).toContain("+ tarea en bucle");
  });

  it("TrackForm: the colors have a name and only the chosen one is pressed", () => {
    const colors = [...views["TrackForm (new)"]().matchAll(/<button[^>]*aria-label="Color [^>]*>/g)].map(([tag]) => tag);
    expect(colors.map((tag) => attr(tag, "aria-label"))).toEqual([
      "Color morado", "Color azul", "Color verde", "Color ámbar",
      "Color rojo", "Color rosa", "Color cian", "Color naranja",
    ]);
    expect(colors.filter((tag) => attr(tag, "aria-pressed") === "true").map((tag) => attr(tag, "aria-label"))).toEqual([
      "Color morado",
    ]);
  });
});
