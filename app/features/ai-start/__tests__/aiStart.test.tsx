import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskCapture } from "@/app/features/activity/TaskCapture";
import { AiAssistFields, aiDraftOf } from "@/app/features/ai-start/AiAssistFields";
import { AiStartButton } from "@/app/features/ai-start/AiStartButton";
import { AiStartModal, AiStartPanel, notesToKeep, promptTaskOf, windowStartOf } from "@/app/features/ai-start/AiStartModal";
import { useAiStart, type AiStartTask } from "@/app/features/ai-start/aiStartStore";
import { DayModal } from "@/app/features/calendar/DayModal";
import { TrackTasksModal } from "@/app/features/tasks/TrackTasksModal";
import { TrackForm } from "@/app/features/tracks/TrackForm";
import type { Cell, Item, TaskAiNotes, Track, TrackConfig } from "@/app/lib/types";

// Monday 14 to Sunday 20 of December 2026; the tasks are for Wednesday 16.
const WEEK = "2026-W51";
const DAY = "2026-12-16";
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
      { id: "3", text: "Leer el capítulo 4", done: false },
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
vi.mock("@/app/lib/supabase", () => ({ supabase: {} }));

const plain: TrackConfig = { kind: "task-based", reflectionLevel: "none", reflectionFields: {} };
const helped: TrackConfig = { ...plain, aiAssist: { on: true, goal: "Aprobar el semestre" } };
const [parcial, resumen, capitulo] = cell.items as Item[];

/** The tasks that offer "Empezar con IA" in a view. */
const offered = (html: string) =>
  [...html.matchAll(/<button[^>]*data-ai-start[^>]*>/g)].map(([tag]) => tag.match(/aria-label="Empezar «([^»]*)» con IA"/)?.[1]);

const views = {
  "the window of a track": () => renderToStaticMarkup(<TrackTasksModal track={track} weekId={WEEK} />),
  "the day of the calendar": () =>
    renderToStaticMarkup(
      <DayModal
        dateKey={DAY}
        dayTasks={cell.items!.map((task) => ({ task, cell, track }))}
        dayStatuses={[]}
        onClose={() => {}}
      />
    ),
  "the list of a day": () =>
    renderToStaticMarkup(
      <TaskCapture
        items={cell.items!}
        day={{ track, dateKey: DAY, cell }}
        color={track.color}
        unsaved={[]}
        onTakeUnsaved={() => {}}
        actions={{
          addTask: async () => true,
          toggleTask: async () => true,
          renameTask: async () => true,
          removeTask: async () => true,
        }}
      />
    ),
};

beforeEach(() => {
  vi.useFakeTimers();
  // Saturday 19 of December 2026, eleven in the morning here.
  vi.setSystemTime(new Date(2026, 11, 19, 11, 0));
  track.config = plain;
  useAiStart.setState({ task: null });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Empezar con IA: where its button shows", () => {
  it.each(Object.entries(views))("%s: on no task while the track hasn't asked for the help", (_, render) => {
    expect(render()).not.toContain("data-ai-start");
  });

  it.each(Object.entries(views))("%s: on each task still to do, once the track has", (_, render) => {
    track.config = helped;
    const html = render();
    expect(offered(html)).toEqual(["Parcial física", "Leer el capítulo 4"]);
    expect(html).toContain('title="Empezar con IA"');
  });

  it("not on a task that is done, nor in a track of sessions or one that turned it off", () => {
    const button = (config: TrackConfig, item: Item) =>
      renderToStaticMarkup(
        <AiStartButton
          track={{ ...track, config }}
          item={item}
          dateKey={DAY}
          dayItems={cell.items!}
          cell={cell}
          className="size-6"
        />
      );
    expect(button(helped, parcial)).toContain("data-ai-start");
    expect(button(helped, resumen)).toBe("");
    expect(button({ ...helped, kind: "session-based" }, parcial)).toBe("");
    expect(button({ ...plain, aiAssist: { on: false, goal: "Aprobar" } }, parcial)).toBe("");
  });

  it("its window is closed until a task asks for it, and then it holds that task and its day", () => {
    expect(renderToStaticMarkup(<AiStartModal />)).toBe("");
    const asked: AiStartTask = { track: { ...track, config: helped }, item: parcial, dateKey: DAY, others: [resumen], cell };
    useAiStart.getState().start(asked);
    expect(useAiStart.getState().task).toBe(asked);
    useAiStart.getState().close();
    expect(useAiStart.getState().task).toBeNull();
  });
});

// ── The window ───────────────────────────────────────────────────────────

const opened = (config: TrackConfig = helped, ai?: TaskAiNotes): AiStartTask => ({
  track: { ...track, config },
  item: ai ? { ...parcial, ai } : parcial,
  dateKey: DAY,
  others: [resumen, capitulo],
  cell,
});
const panel = (task: AiStartTask) => renderToStaticMarkup(<AiStartPanel task={task} />);
const promptOf = (html: string) => html.match(/<textarea[^>]*data-ai-prompt[^>]*>([^<]*)<\/textarea>/)?.[1] ?? "";
const buttonsOf = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, content]) => content.replace(/<[^>]*>/g, "").trim());
/** The chosen one of a group of buttons ("data-ai-approaches", "data-ai-times"). */
const chosen = (html: string, group: string) => {
  const inside = html.match(new RegExp(`<div[^>]*${group}[^>]*>(.*?)</div>`))?.[1] ?? "";
  return [...inside.matchAll(/<button[^>]*aria-pressed="true"[^>]*>(.*?)<\/button>/g)].map(([, text]) => text.replace(/<[^>]*>/g, ""));
};

describe("Empezar con IA: the window of a task", () => {
  it("writes the prompt from the task, its track, its day and the tasks next to it", () => {
    expect(promptOf(panel(opened()))).toBe(
      [
        "Voy a empezar una tarea y quiero tu ayuda para arrancar, no para que la resuelvas por mí.",
        "",
        "Proyecto: «Universidad»",
        "- Objetivo: Aprobar el semestre",
        "",
        "Tarea: «Parcial física»",
        "- Fecha programada: miércoles 16 de diciembre",
        "- Estado: pendiente, con 3 días de retraso",
        "- Otras tareas de ese día en este proyecto: «Resumen clase» (hecha), «Leer el capítulo 4»",
        "",
        "Lo que necesito (Primer paso):",
        "1. Ayúdame a decir en una frase qué significa terminar esta tarea.",
        "2. Si te falta algo para ayudarme bien, hazme antes hasta tres preguntas cortas.",
        "3. Dime el primer paso concreto: una acción que pueda empezar ya y terminar en 15 a 25 minutos, y cómo sabré que la terminé.",
        "4. Después, los dos o tres pasos siguientes, en una línea cada uno.",
        "",
        "No hagas la tarea completa: quiero empezarla yo. Responde corto y directo.",
      ].join("\n")
    );
  });

  it("shows the essentials: the five kinds of help, the time, and what to do with the prompt", () => {
    const html = panel(opened());
    expect(buttonsOf(html)).toEqual([
      "Primer paso",
      "Plan de ejecución",
      "Aprender y comprender",
      "Desbloquearme",
      "Revisión crítica",
      "5 min",
      "15 min",
      "30 min",
      "60 min",
      "Personalizado",
      "Sin límite",
      "Resultado esperado y contexto",
      "Copiar",
      "Abrir ChatGPT",
      "Abrir Claude",
    ]);
    // What a task nobody touched starts with.
    expect(chosen(html, "data-ai-approaches")).toEqual(["Primer paso"]);
    expect(chosen(html, "data-ai-times")).toEqual(["Sin límite"]);
    expect(html).toContain("Una acción concreta e inmediata para comenzar.");
    // The rest waits folded, and the field for another time only shows when asked for.
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-ai-details/);
    expect(html).not.toContain("Resultado esperado (opcional)");
    expect(html).not.toContain("data-ai-custom");
  });

  it("says the prompt is the one written here, and offers nothing to undo", () => {
    const html = panel(opened());
    expect(html).toMatch(/<span[^>]*data-ai-origin="generated"[^>]*>Generado<\/span>/);
    for (const absent of ["data-ai-edited", "data-ai-regenerate", "data-ai-confirm", "Editado a mano"]) {
      expect(html).not.toContain(absent);
    }
    // Nothing is being saved, and it says nothing of it.
    expect(html).toMatch(/<span[^>]*data-ai-saved="idle"[^>]*><\/span>/);
  });

  it("every field has its name", () => {
    const html = panel(opened(helped, { outcome: "Un resumen", minutes: 45 }));
    const fields = [...html.matchAll(/<(?:input|textarea)[^>]*>/g)].map(([tag]) => tag);
    expect(fields).toHaveLength(4);
    for (const tag of fields) {
      const id = tag.match(/ id="([^"]*)"/)?.[1];
      expect(id ? html.includes(`for="${id}"`) : / aria-label="[^"]+"/.test(tag)).toBe(true);
    }
    for (const group of ["data-ai-approaches", "data-ai-times"]) {
      const labelledBy = html.match(new RegExp(`<div role="group" aria-labelledby="([^"]*)"[^>]*${group}`))?.[1];
      expect(html).toContain(`id="${labelledBy}"`);
    }
  });

  it("starts with the kind of help its track asks for, and with what the track always says", () => {
    const config: TrackConfig = {
      ...plain,
      aiAssist: {
        on: true,
        goal: "Mantener el sistema clínico",
        context: "Proyecto de software en producción.",
        instructions: "Prioriza la seguridad.\nAnaliza el código antes de proponer cambios.",
        approach: "plan",
      },
    };
    const html = panel(opened(config));
    expect(chosen(html, "data-ai-approaches")).toEqual(["Plan de ejecución"]);
    const prompt = promptOf(html);
    expect(prompt).toContain("Proyecto: «Universidad»\n- Objetivo: Mantener el sistema clínico\n- Contexto: Proyecto de software en producción.\n");
    expect(prompt).toContain("Lo que necesito (Plan de ejecución):");
    expect(prompt).toContain(
      "Instrucciones que valen siempre en este proyecto:\nPrioriza la seguridad.\nAnaliza el código antes de proponer cambios.\n"
    );
  });

  it("comes back as the task was left: its kind of help, its time, what was written", () => {
    const html = panel(
      opened(helped, { outcome: "Un resumen de dos páginas", context: "Tengo los apuntes.", approach: "learn", minutes: 30 })
    );
    expect(chosen(html, "data-ai-approaches")).toEqual(["Aprender y comprender"]);
    expect(chosen(html, "data-ai-times")).toEqual(["30 min"]);
    // What is written there shows without asking for it.
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*data-ai-details/);
    expect(html).toContain('value="Un resumen de dos páginas"');
    expect(html).toContain(">Tengo los apuntes.</textarea>");
    const prompt = promptOf(html);
    expect(prompt).toContain("Lo que necesito (Aprender y comprender):");
    expect(prompt).toContain("- Resultado esperado: Un resumen de dos páginas");
    expect(prompt).toContain("- Contexto y recursos: Tengo los apuntes.");
    expect(prompt).toContain("- Tiempo disponible ahora: 30 minutos");
    expect(html).toContain('data-ai-origin="generated"');
  });

  it("a time that isn't one of the four comes back in its own field", () => {
    const html = panel(opened(helped, { minutes: 45 }));
    expect(chosen(html, "data-ai-times")).toEqual(["Personalizado"]);
    expect(html).toMatch(/<input[^>]*data-ai-custom[^>]*>/);
    expect(html.match(/<input[^>]*data-ai-custom[^>]*>/)?.[0]).toContain('value="45"');
    expect(promptOf(html)).toContain("- Tiempo disponible ahora: 45 minutos");
  });

  it("a prompt the user edited comes back as they left it, told apart from one written here", () => {
    const html = panel(opened(helped, { approach: "review", minutes: 15, prompt: "Mi propio prompt.\nCon dos líneas." }));
    expect(promptOf(html)).toBe("Mi propio prompt.\nCon dos líneas.");
    expect(html).toMatch(/<span[^>]*data-ai-origin="manual"[^>]*>Editado a mano<\/span>/);
    expect(html).toContain("data-ai-edited");
    expect(buttonsOf(html)).toContain("Regenerar");
    // Replacing it is only ever asked: nothing is asked until then.
    expect(html).not.toContain("data-ai-confirm");
    // What was chosen for it is still shown as chosen.
    expect(chosen(html, "data-ai-approaches")).toEqual(["Revisión crítica"]);
    expect(chosen(html, "data-ai-times")).toEqual(["15 min"]);
  });

  it("says the days of a task en bucle and the names of its files", () => {
    const rule = { id: "abc123", text: "Repasar apuntes", days: [0, 2, 4], start: "2026-12-01" };
    const looped: Track = { ...track, config: { ...helped, repeats: [rule] } };
    const item: Item = {
      id: "rep-abc123-20261216",
      text: "Repasar apuntes",
      done: false,
      files: [{ id: "f", name: "apuntes.pdf", size: 1, type: "application/pdf", key: "u/x/f/apuntes.pdf", at: 0 }],
    };
    expect(promptTaskOf({ track: looped, item, dateKey: DAY, others: [], cell }, "2026-12-16")).toEqual({
      trackName: "Universidad",
      trackGoal: "Aprobar el semestre",
      trackContext: "",
      trackInstructions: "",
      text: "Repasar apuntes",
      dateKey: DAY,
      todayKey: "2026-12-16",
      others: [],
      files: ["apuntes.pdf"],
      repeats: "lun, mié y vie",
    });
    // One the user wrote has no days to say.
    expect(promptTaskOf({ track: looped, item: parcial, dateKey: DAY, others: [], cell }, DAY).repeats).toBeUndefined();
  });
});

describe("Empezar con IA: what the task keeps of its window", () => {
  const untouched = { outcome: "", context: "", approach: "first-step" as const, minutes: null, manual: null };

  it("a window nobody touched keeps nothing", () => {
    expect(windowStartOf(opened())).toEqual(untouched);
    expect(notesToKeep(opened(), untouched)).toBeNull();
  });

  it("keeps what was written, the time, and a prompt edited by hand", () => {
    expect(
      notesToKeep(opened(), { outcome: " Un borrador ", context: "Tengo el índice.", approach: "first-step", minutes: 30, manual: "Mi prompt" })
    ).toEqual({ outcome: "Un borrador", context: "Tengo el índice.", minutes: 30, prompt: "Mi prompt" });
  });

  it("the kind of help is kept only when it isn't the track's own", () => {
    const planTrack: TrackConfig = { ...plain, aiAssist: { on: true, approach: "plan" } };
    expect(notesToKeep(opened(), { ...untouched, approach: "learn" })).toEqual({ approach: "learn" });
    expect(notesToKeep(opened(planTrack), { ...untouched, approach: "plan" })).toBeNull();
    expect(notesToKeep(opened(planTrack), { ...untouched, approach: "first-step" })).toEqual({ approach: "first-step" });
    // So a task that never chose follows its track when the track changes its mind.
    expect(windowStartOf(opened(planTrack)).approach).toBe("plan");
    expect(windowStartOf(opened(planTrack, { approach: "unblock" })).approach).toBe("unblock");
  });

  it("what it keeps is what the window opens with the next time", () => {
    const left = { outcome: "Un borrador", context: "Tengo el índice.", approach: "review" as const, minutes: 45, manual: "Mi prompt" };
    const kept = notesToKeep(opened(), left);
    expect(windowStartOf(opened(helped, kept ?? undefined))).toEqual(left);
  });

  it("notes that aren't what they should be open as if there were none", () => {
    const odd = { outcome: 7, approach: "questions", minutes: -3, prompt: "  " } as unknown as TaskAiNotes;
    expect(windowStartOf(opened(helped, odd))).toEqual(untouched);
  });
});

// ── The track's form ─────────────────────────────────────────────────────

describe("Asistencia con IA: the option of a track", () => {
  const fields = (config?: TrackConfig) =>
    renderToStaticMarkup(<AiAssistFields value={aiDraftOf(config && { config })} onChange={() => {}} />);
  const labels = (html: string) => [...html.matchAll(/<label[^>]*for=[^>]*>([^<]*)<\/label>/g)].map(([, text]) => text);

  it("a new track has it, turned off, and asks nothing more", () => {
    const html = renderToStaticMarkup(<TrackForm />);
    expect(html).toContain("data-ai-assist");
    expect(html).toContain("Asistencia con IA");
    const off = fields();
    expect(off).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(labels(off)).toEqual([]);
    expect(off).not.toContain("data-ai-more");
  });

  it("turned on, it asks what the track is for and the usual kind of help; the long texts wait folded", () => {
    const html = fields(helped);
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    expect(labels(html)).toEqual(["Objetivo del track (opcional)", "Enfoque predeterminado"]);
    expect(html).toContain('value="Aprobar el semestre"');
    expect([...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map(([, name]) => name)).toEqual([
      "Primer paso",
      "Plan de ejecución",
      "Aprender y comprender",
      "Desbloquearme",
      "Revisión crítica",
    ]);
    expect(html.match(/<option[^>]*selected[^>]*>([^<]*)</)?.[1]).toBe("Primer paso");
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-ai-more/);
    expect(html).not.toContain("Contexto permanente");
  });

  it("a track that wrote its context or its instructions shows them, with its kind of help", () => {
    const html = fields({
      ...plain,
      aiAssist: { on: true, context: "Tercer semestre de física.", instructions: "Explica los conceptos.", approach: "learn" },
    });
    expect(labels(html)).toEqual([
      "Objetivo del track (opcional)",
      "Enfoque predeterminado",
      "Contexto permanente (opcional)",
      "Instrucciones para la IA (opcional)",
    ]);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*data-ai-more/);
    expect(html).toContain(">Tercer semestre de física.</textarea>");
    expect(html).toContain(">Explica los conceptos.</textarea>");
    expect(html.match(/<option[^>]*selected[^>]*>([^<]*)</)?.[1]).toBe("Aprender y comprender");
    expect(html).toContain("Lo que necesitas saber para abordar la tarea. Se puede cambiar en cada tarea.");
  });

  it("the form of a track that has it opens with it on", () => {
    const html = renderToStaticMarkup(<TrackForm existing={{ ...track, config: helped }} />);
    expect(html).toContain("Objetivo del track (opcional)");
    expect(html).toContain('value="Aprobar el semestre"');
  });

  it("a track of sessions doesn't have it: it has no tasks to start", () => {
    const sessions: TrackConfig = { kind: "session-based", reflectionLevel: "none", reflectionFields: {} };
    expect(renderToStaticMarkup(<TrackForm existing={{ ...track, config: sessions }} />)).not.toContain("data-ai-assist");
  });
});
