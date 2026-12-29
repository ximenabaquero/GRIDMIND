import { describe, expect, it } from "vitest";
import { AI_APPROACHES } from "@/app/lib/aiAssist";
import {
  ASSISTANTS,
  MAX_ASSISTANT_URL,
  assistantUrl,
  buildStartPrompt,
  timeWords,
  type StartPromptTask,
} from "@/app/features/ai-start/startPrompt";

// Saturday 19 of December 2026.
const TODAY = "2026-12-19";

const task: StartPromptTask = {
  trackName: "Tesis",
  text: "Escribir la introducción",
  dateKey: TODAY,
  todayKey: TODAY,
  others: [],
  files: [],
};
const NOTHING = { outcome: "", context: "" };
const IDS = AI_APPROACHES.map((approach) => approach.id);

const facts = (prompt: string) => prompt.split("\n").filter((line) => line.startsWith("- "));
const steps = (prompt: string) => prompt.split("\n").filter((line) => /^\d+\. /.test(line));
const fact = (prompt: string, title: string) => facts(prompt).find((line) => line.startsWith(`- ${title}`));

describe("buildStartPrompt: what it says of the task", () => {
  it("with only a task and its track it is whole, and has no line for what nobody said", () => {
    expect(buildStartPrompt(task, NOTHING, "first-step")).toBe(
      [
        "Voy a empezar una tarea y quiero tu ayuda para arrancar, no para que la resuelvas por mí.",
        "",
        "Proyecto: «Tesis»",
        "",
        "Tarea: «Escribir la introducción»",
        "- Fecha programada: hoy",
        "- Estado: pendiente",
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

  it("everything it knows goes in, each thing once and in the same order", () => {
    const prompt = buildStartPrompt(
      {
        ...task,
        trackGoal: "Entregar la tesis en junio",
        trackContext: "Tesis de maestría en sociología",
        trackInstructions: "Cita siempre en APA.",
        repeats: "lun, mié y vie",
        others: [
          { text: "Leer a Bourdieu", done: true },
          { text: "Ordenar la bibliografía", done: false },
        ],
        files: ["guia.pdf", "notas.docx"],
      },
      { outcome: "Un borrador de una página", context: "Ya tengo el índice", minutes: 30 },
      "first-step"
    );
    expect(facts(prompt)).toEqual([
      "- Objetivo: Entregar la tesis en junio",
      "- Contexto: Tesis de maestría en sociología",
      "- Fecha programada: hoy",
      "- Estado: pendiente",
      "- Se repite cada semana (lun, mié y vie)",
      "- Resultado esperado: Un borrador de una página",
      "- Contexto y recursos: Ya tengo el índice",
      "- Archivos que tengo a mano: guia.pdf, notas.docx",
      "- Tiempo disponible ahora: 30 minutos",
      "- Otras tareas de ese día en este proyecto: «Leer a Bourdieu» (hecha), «Ordenar la bibliografía»",
    ]);
    // The project, the task, what is asked, what the track always asks, what is not wanted.
    const order = ["Proyecto: «Tesis»", "Tarea: «Escribir", "Lo que necesito (Primer paso):", "Instrucciones que valen siempre", "No hagas la tarea completa"];
    const places = order.map((part) => prompt.indexOf(part));
    expect(places.every((at) => at >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it("says the day as seen from today, and how late the task is", () => {
    const on = (dateKey: string) => {
      const prompt = buildStartPrompt({ ...task, dateKey }, NOTHING, "first-step");
      return [fact(prompt, "Fecha programada"), fact(prompt, "Estado")];
    };
    expect(on("2026-12-19")).toEqual(["- Fecha programada: hoy", "- Estado: pendiente"]);
    expect(on("2026-12-20")).toEqual(["- Fecha programada: mañana", "- Estado: pendiente"]);
    expect(on("2026-12-23")).toEqual(["- Fecha programada: miércoles 23 de diciembre", "- Estado: pendiente"]);
    expect(on("2026-12-18")).toEqual(["- Fecha programada: ayer", "- Estado: pendiente, con 1 día de retraso"]);
    expect(on("2026-12-16")).toEqual([
      "- Fecha programada: miércoles 16 de diciembre",
      "- Estado: pendiente, con 3 días de retraso",
    ]);
  });

  it("several lines of context go under their title", () => {
    const prompt = buildStartPrompt(
      { ...task, trackContext: "Sistema en producción.\n\n  Lo usan tres clínicas. " },
      { outcome: "", context: " Tengo   el índice.\n\n\nFalta la bibliografía.  " },
      "first-step"
    );
    expect(prompt).toContain("- Contexto:\n  Sistema en producción.\n  Lo usan tres clínicas.\n");
    expect(prompt).toContain("- Contexto y recursos:\n  Tengo el índice.\n  Falta la bibliografía.\n");
  });

  it("names up to five other tasks and eight files, and counts the rest", () => {
    const others = Array.from({ length: 7 }, (_, i) => ({ text: `Tarea ${i + 1}`, done: false }));
    const files = Array.from({ length: 10 }, (_, i) => `f${i + 1}.pdf`);
    const prompt = buildStartPrompt({ ...task, others, files }, NOTHING, "first-step");
    expect(fact(prompt, "Otras tareas")).toBe(
      "- Otras tareas de ese día en este proyecto: «Tarea 1», «Tarea 2», «Tarea 3», «Tarea 4», «Tarea 5» y 2 más"
    );
    expect(fact(prompt, "Archivos")).toBe(
      "- Archivos que tengo a mano: f1.pdf, f2.pdf, f3.pdf, f4.pdf, f5.pdf, f6.pdf, f7.pdf, f8.pdf y 2 más"
    );
  });

  it("the other tasks of the day only go where they say something: what to do and when", () => {
    const withOthers = { ...task, others: [{ text: "Leer a Bourdieu", done: true }] };
    const has = (id: (typeof IDS)[number]) => buildStartPrompt(withOthers, NOTHING, id).includes("Otras tareas");
    expect(IDS.filter(has)).toEqual(["first-step", "plan", "unblock"]);
  });

  it("tidies what was typed and cuts what is too long", () => {
    const prompt = buildStartPrompt(
      { ...task, text: "  Escribir \n la   introducción ", trackName: " Tesis ", others: [{ text: "   ", done: false }], files: ["", " a.pdf "] },
      { outcome: `  ${"x".repeat(400)}  `, context: "y".repeat(2000) },
      "first-step"
    );
    expect(prompt).toContain("Tarea: «Escribir la introducción»");
    expect(prompt).toContain("Proyecto: «Tesis»");
    expect(prompt).not.toContain("Otras tareas");
    expect(fact(prompt, "Archivos")).toBe("- Archivos que tengo a mano: a.pdf");
    expect(fact(prompt, "Resultado esperado")).toBe(`- Resultado esperado: ${"x".repeat(300)}`);
    expect(fact(prompt, "Contexto y recursos")).toBe(`- Contexto y recursos: ${"y".repeat(1500)}`);
  });

  it("a cut never leaves half an emoji, so the prompt can always go in an address", () => {
    const GRIN = "\u{1F600}";
    const prompt = buildStartPrompt(
      { ...task, others: [{ text: `${"y".repeat(199)}${GRIN} y más`, done: false }] },
      { outcome: `${"x".repeat(299)}${GRIN} y más`, context: "" },
      "first-step"
    );
    expect(fact(prompt, "Resultado esperado")).toBe(`- Resultado esperado: ${"x".repeat(299)}`);
    expect(fact(prompt, "Otras tareas")).toBe(`- Otras tareas de ese día en este proyecto: «${"y".repeat(199)}»`);
    expect(() => encodeURIComponent(prompt)).not.toThrow();
    expect(assistantUrl("claude", prompt)).toContain("?q=");
  });

  it("never leaves a title with nothing after it", () => {
    for (const id of IDS) {
      const prompt = buildStartPrompt({ ...task, trackGoal: "  ", trackContext: "\n", trackInstructions: " " }, { outcome: " ", context: "\n \n" }, id);
      expect(prompt).not.toMatch(/^- [^:\n]+:\s*$/m);
      expect(prompt).not.toContain("Instrucciones que valen siempre");
      expect(prompt).not.toContain("\n\n\n");
      expect(prompt).not.toContain("undefined");
    }
  });
});

describe("buildStartPrompt: the kind of help", () => {
  it("each one asks for something else, says its name and keeps the task and the project", () => {
    const prompts = IDS.map((id) => buildStartPrompt({ ...task, trackGoal: "Entregar la tesis" }, NOTHING, id));
    expect(new Set(prompts).size).toBe(IDS.length);
    expect(new Set(prompts.map((prompt) => prompt.split("\n")[0])).size).toBe(IDS.length);
    expect(new Set(prompts.map((prompt) => prompt.split("\n").at(-1))).size).toBe(IDS.length);
    prompts.forEach((prompt, i) => {
      expect(prompt).toContain(`Lo que necesito (${AI_APPROACHES[i].name}):`);
      expect(prompt).toContain("Proyecto: «Tesis»\n- Objetivo: Entregar la tesis");
      expect(prompt).toContain("Tarea: «Escribir la introducción»");
      expect(steps(prompt).length).toBeGreaterThanOrEqual(3);
    });
  });

  it("none asks for the task done", () => {
    const closes = IDS.map((id) => buildStartPrompt(task, NOTHING, id).split("\n").at(-1));
    expect(closes).toEqual([
      "No hagas la tarea completa: quiero empezarla yo. Responde corto y directo.",
      "No desarrolles los pasos: solo el plan. Lo que cambie lo decido yo.",
      "No resuelvas la tarea ni sus ejercicios: quiero entenderla y hacerla yo.",
      "Sé práctico y directo. Qué alternativa tomo lo decido yo.",
      "No reescribas el trabajo completo: señala y explica. Los cambios los hago yo.",
    ]);
  });

  it("the plan is steps with their time, learning is concepts, unblocking is obstacles, reviewing is a piece of work", () => {
    expect(buildStartPrompt(task, NOTHING, "plan")).toContain("pasos accionables, entre 3 y 7, en orden, cada uno con su tiempo estimado");
    expect(buildStartPrompt(task, NOTHING, "learn")).toContain("qué conceptos o conocimientos necesito para esta tarea");
    expect(buildStartPrompt(task, NOTHING, "unblock")).toContain("los obstáculos más probables en esta tarea");
    const review = buildStartPrompt(task, NOTHING, "review");
    expect(review).toContain("Si todavía no te lo he pasado, pídemelo antes de opinar");
    expect(review).toContain("Evalúalo contra lo que pide la tarea");
    expect(buildStartPrompt(task, { outcome: "Dos páginas", context: "" }, "review")).toContain(
      "Evalúalo contra el resultado esperado"
    );
  });

  it("without a result in mind, the first step and the plan start by saying what done means", () => {
    const defines = (id: (typeof IDS)[number], outcome: string) =>
      /qué significa terminar esta tarea/.test(buildStartPrompt(task, { outcome, context: "" }, id));
    expect(IDS.filter((id) => defines(id, ""))).toEqual(["first-step", "plan"]);
    expect(IDS.filter((id) => defines(id, "Un borrador"))).toEqual([]);
  });

  it("the same task, notes and kind always give the same prompt", () => {
    const notes = { outcome: "Un borrador", context: "Tengo el índice", minutes: 15 };
    for (const id of IDS) expect(buildStartPrompt(task, notes, id)).toBe(buildStartPrompt(task, notes, id));
  });
});

describe("buildStartPrompt: the time there is", () => {
  it("says it, and every kind of help fits what it asks into it", () => {
    for (const id of IDS) {
      const prompt = buildStartPrompt(task, { ...NOTHING, minutes: 30 }, id);
      expect(fact(prompt, "Tiempo disponible")).toBe("- Tiempo disponible ahora: 30 minutos");
      expect(steps(prompt).some((step) => step.includes("30 minutos"))).toBe(true);
    }
  });

  it("without it there is no line for it, and nothing speaks of a time the user didn't give", () => {
    for (const id of IDS) {
      const prompt = buildStartPrompt(task, NOTHING, id);
      expect(prompt).not.toContain("Tiempo disponible");
      expect(prompt).not.toContain("Solo tengo");
    }
  });

  it("the first step is no longer one of 15 to 25 minutes when the user has five", () => {
    const free = buildStartPrompt(task, NOTHING, "first-step");
    const five = buildStartPrompt(task, { ...NOTHING, minutes: 5 }, "first-step");
    expect(free).toContain("15 a 25 minutos");
    expect(five).not.toContain("15 a 25 minutos");
    expect(five).toContain("en el tiempo que tengo (5 minutos)");
  });

  it("with ten minutes or less there is room to act, not to answer questions first", () => {
    const short = { ...NOTHING, minutes: 10 };
    expect(steps(buildStartPrompt(task, short, "first-step"))).toEqual([
      "1. Dime el primer paso concreto: una acción que pueda empezar ya y terminar en el tiempo que tengo (10 minutos), y cómo sabré que la terminé.",
      "2. Después, en una línea, por dónde seguiría cuando tenga más tiempo.",
    ]);
    expect(buildStartPrompt(task, short, "unblock")).not.toContain("preguntas cortas");
    expect(buildStartPrompt(task, { ...NOTHING, minutes: 11 }, "unblock")).toContain("preguntas cortas");
  });

  it("a time that isn't one is as none", () => {
    for (const minutes of [0, -5, Number.NaN, 100_000]) {
      expect(buildStartPrompt(task, { ...NOTHING, minutes }, "plan")).toBe(buildStartPrompt(task, NOTHING, "plan"));
    }
  });

  it("is said in minutes and hours", () => {
    expect([1, 5, 45, 60, 61, 90, 120, 150].map(timeWords)).toEqual([
      "1 minuto",
      "5 minutos",
      "45 minutos",
      "1 hora",
      "1 hora y 1 minuto",
      "1 hora y 30 minutos",
      "2 horas",
      "2 horas y 30 minutos",
    ]);
  });
});

describe("buildStartPrompt: what the track always asks", () => {
  it("goes after the steps, in the user's words, and wins over them", () => {
    const prompt = buildStartPrompt(
      { ...task, trackInstructions: "Explica los conceptos.\nNo resuelvas los ejercicios." },
      NOTHING,
      "plan"
    );
    expect(prompt).toContain(
      [
        "Instrucciones que valen siempre en este proyecto:",
        "Explica los conceptos.",
        "No resuelvas los ejercicios.",
        "Si algo de lo anterior choca con ellas, sigue estas.",
        "",
        "No desarrolles los pasos: solo el plan. Lo que cambie lo decido yo.",
      ].join("\n")
    );
  });

  it("is in the prompt of every kind of help", () => {
    for (const id of IDS) {
      expect(buildStartPrompt({ ...task, trackInstructions: "Prioriza la seguridad." }, NOTHING, id)).toContain(
        "Instrucciones que valen siempre en este proyecto:\nPrioriza la seguridad.\n"
      );
    }
  });
});

describe("assistantUrl", () => {
  it("opens the assistant with the prompt in its field", () => {
    expect(assistantUrl("claude", "¿Por dónde empiezo?\nGracias")).toBe(
      "https://claude.ai/new?q=%C2%BFPor%20d%C3%B3nde%20empiezo%3F%0AGracias"
    );
    expect(assistantUrl("chatgpt", "a & b = c")).toBe("https://chatgpt.com/?q=a%20%26%20b%20%3D%20c");
  });

  it("a prompt too long for an address, or none, opens it empty", () => {
    expect(assistantUrl("claude", "ñ".repeat(3000))).toBe(ASSISTANTS.claude.url);
    expect(assistantUrl("chatgpt", "   ")).toBe(ASSISTANTS.chatgpt.url);
    const fits = "a".repeat(MAX_ASSISTANT_URL - `${ASSISTANTS.claude.url}?q=`.length);
    expect(assistantUrl("claude", fits)).toHaveLength(MAX_ASSISTANT_URL);
    expect(assistantUrl("claude", `${fits}a`)).toBe(ASSISTANTS.claude.url);
  });

  // A prompt edited by hand may hold half a character (a cut somewhere): it can't be
  // written in an address, and the button that opens the assistant would do nothing.
  it("half a character in the prompt doesn't stop it: the rest goes", () => {
    const half = "\u{1F600}".slice(0, 1);
    expect(assistantUrl("claude", `Hola${half}`)).toBe(`${ASSISTANTS.claude.url}?q=Hola`);
    expect(assistantUrl("chatgpt", ` ${half} `)).toBe(ASSISTANTS.chatgpt.url);
  });

  it("only ever goes to the two assistants, over https", () => {
    for (const id of ["chatgpt", "claude"] as const) {
      const url = new URL(assistantUrl(id, "hola"));
      expect(url.protocol).toBe("https:");
      expect(["chatgpt.com", "claude.ai"]).toContain(url.hostname);
    }
  });
});
