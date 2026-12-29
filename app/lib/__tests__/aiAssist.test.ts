import { describe, expect, it } from "vitest";
import {
  AI_APPROACHES,
  DEFAULT_APPROACH,
  MAX_GOAL,
  MAX_INSTRUCTIONS,
  MAX_MINUTES,
  MAX_NOTES_CONTEXT,
  MAX_OUTCOME,
  MAX_PROMPT,
  MAX_TRACK_CONTEXT,
  aiNotesOf,
  aiSettingsOf,
  hasAiAssist,
  isAiApproach,
  minutesOf,
  sameAiNotes,
  tidyAiNotes,
  withAiAssist,
  withAiNotes,
} from "@/app/lib/aiAssist";
import type { Item, TrackConfig } from "@/app/lib/types";

const tasks: TrackConfig = { kind: "task-based", reflectionLevel: "none", reflectionFields: {} };
const sessions: TrackConfig = { kind: "session-based", reflectionLevel: "none", reflectionFields: {} };

describe("the kinds of help", () => {
  it("are five, each with its name and what it is for", () => {
    expect(AI_APPROACHES.map((approach) => approach.name)).toEqual([
      "Primer paso",
      "Plan de ejecución",
      "Aprender y comprender",
      "Desbloquearme",
      "Revisión crítica",
    ]);
    for (const approach of AI_APPROACHES) expect(approach.hint.length).toBeGreaterThan(10);
    expect(new Set(AI_APPROACHES.map((approach) => approach.id)).size).toBe(5);
  });

  it("only those are one", () => {
    expect(isAiApproach("plan")).toBe(true);
    expect(isAiApproach(DEFAULT_APPROACH)).toBe(true);
    for (const other of ["questions", "", "Plan", null, undefined, 2]) expect(isAiApproach(other)).toBe(false);
  });
});

describe("hasAiAssist", () => {
  it("is only for a track with tasks that asked for it", () => {
    expect(hasAiAssist({ config: { ...tasks, aiAssist: { on: true } } })).toBe(true);
    expect(hasAiAssist({ config: tasks })).toBe(false);
    expect(hasAiAssist({ config: { ...tasks, aiAssist: { on: false, goal: "Aprobar" } } })).toBe(false);
  });

  it("a track of sessions, or an archived one, has no tasks to start", () => {
    expect(hasAiAssist({ config: { ...sessions, aiAssist: { on: true } } })).toBe(false);
    expect(hasAiAssist({ config: { ...tasks, aiAssist: { on: true } }, archivedAt: 1 })).toBe(false);
  });

  it("what is stored may not be what the type says", () => {
    const odd = { ...tasks, aiAssist: { on: "yes" } } as unknown as TrackConfig;
    expect(hasAiAssist({ config: odd })).toBe(false);
  });
});

describe("aiSettingsOf", () => {
  it("a track from before there was any of this says nothing, and starts with the first step", () => {
    const nothing = { goal: "", context: "", instructions: "", approach: "first-step" };
    expect(aiSettingsOf({ config: tasks })).toEqual(nothing);
    // The first version kept only whether it was on and what the track was for.
    expect(aiSettingsOf({ config: { ...tasks, aiAssist: { on: true, goal: "Aprobar el semestre" } } })).toEqual({
      ...nothing,
      goal: "Aprobar el semestre",
    });
  });

  it("gives what the track says, tidied", () => {
    const config: TrackConfig = {
      ...tasks,
      aiAssist: {
        on: true,
        goal: "  Mantener   el sistema\nclínico ",
        context: " Software en producción. \r\n\r\n\r\n Lo usan   tres clínicas. ",
        instructions: "Prioriza la seguridad.\n\nAnaliza el código antes de proponer cambios.",
        approach: "plan",
      },
    };
    expect(aiSettingsOf({ config })).toEqual({
      goal: "Mantener el sistema clínico",
      context: "Software en producción.\nLo usan tres clínicas.",
      instructions: "Prioriza la seguridad.\nAnaliza el código antes de proponer cambios.",
      approach: "plan",
    });
  });

  it("whatever is stored gives texts within their limits and a kind of help that exists", () => {
    const odd = {
      ...tasks,
      aiAssist: { on: true, goal: 7, context: ["x"], instructions: "y".repeat(5000), approach: "questions" },
    } as unknown as TrackConfig;
    const settings = aiSettingsOf({ config: odd });
    expect(settings.goal).toBe("");
    expect(settings.context).toBe("");
    expect(settings.instructions).toHaveLength(MAX_INSTRUCTIONS);
    expect(settings.approach).toBe(DEFAULT_APPROACH);
  });
});

describe("withAiAssist", () => {
  it("turns it on, with what was written tidied and nothing for what wasn't", () => {
    expect(withAiAssist(tasks, true, { goal: "  Entregar   la tesis\nen junio " }).aiAssist).toEqual({
      on: true,
      goal: "Entregar la tesis en junio",
    });
    expect(withAiAssist(tasks, true, { goal: "   ", context: "\n", instructions: " " }).aiAssist).toEqual({ on: true });
    expect(withAiAssist(tasks, true, {}).aiAssist).toEqual({ on: true });
  });

  it("keeps the context, the instructions and a kind of help that isn't the usual one", () => {
    expect(
      withAiAssist(tasks, true, {
        goal: "Aprobar el semestre",
        context: "Tercer semestre de física.",
        instructions: "Explica los conceptos.\nNo resuelvas los ejercicios.",
        approach: "learn",
      }).aiAssist
    ).toEqual({
      on: true,
      goal: "Aprobar el semestre",
      context: "Tercer semestre de física.",
      instructions: "Explica los conceptos.\nNo resuelvas los ejercicios.",
      approach: "learn",
    });
    // The usual one isn't stored: a track that never chose keeps following it.
    expect(withAiAssist(tasks, true, { approach: "first-step" }).aiAssist).toEqual({ on: true });
    expect(withAiAssist(tasks, true, { approach: "nope" as never }).aiAssist).toEqual({ on: true });
  });

  it("off, it keeps what was written to find it again; with nothing written, it leaves no trace", () => {
    const on = withAiAssist(tasks, true, { goal: "Aprobar", instructions: "Explica." });
    expect(withAiAssist(on, false, { goal: "Aprobar", instructions: "Explica." }).aiAssist).toEqual({
      on: false,
      goal: "Aprobar",
      instructions: "Explica.",
    });
    expect(withAiAssist(on, false, { approach: "review" }).aiAssist).toEqual({ on: false, approach: "review" });
    expect("aiAssist" in withAiAssist(on, false, {})).toBe(false);
    expect("aiAssist" in withAiAssist(on, false, { goal: " ", approach: "first-step" })).toBe(false);
  });

  it("doesn't change the config it was given, nor the rest of it", () => {
    const config: TrackConfig = { ...tasks, taskMode: { mustHaveItems: true }, aiAssist: { on: true } };
    const next = withAiAssist(config, false, {});
    expect(config.aiAssist).toEqual({ on: true });
    expect(next).toEqual({ ...tasks, taskMode: { mustHaveItems: true } });
  });

  it("each text has its limit", () => {
    const long = withAiAssist(tasks, true, { goal: "a".repeat(999), context: "b".repeat(999), instructions: "c".repeat(999) });
    expect(long.aiAssist?.goal).toHaveLength(MAX_GOAL);
    expect(long.aiAssist?.context).toHaveLength(MAX_TRACK_CONTEXT);
    expect(long.aiAssist?.instructions).toHaveLength(MAX_INSTRUCTIONS);
  });

  it("a text is cut between two characters, never through an emoji", () => {
    const GRIN = "\u{1F600}";
    const config = withAiAssist(tasks, true, { goal: `${"g".repeat(MAX_GOAL - 1)}${GRIN}` });
    expect(config.aiAssist?.goal).toBe("g".repeat(MAX_GOAL - 1));
  });

  it("what it stores is what aiSettingsOf reads back", () => {
    const settings = { goal: "Aprobar", context: "Tercer semestre.", instructions: "Explica.", approach: "unblock" as const };
    expect(aiSettingsOf({ config: withAiAssist(tasks, true, settings) })).toEqual(settings);
  });
});

describe("minutesOf", () => {
  it("is a whole number of minutes, from one to ten hours", () => {
    expect([1, 15, 45.4, MAX_MINUTES].map(minutesOf)).toEqual([1, 15, 45, MAX_MINUTES]);
    for (const other of [0, 0.2, -5, MAX_MINUTES + 1, Number.NaN, Infinity, "15", null, undefined]) {
      expect(minutesOf(other)).toBeUndefined();
    }
  });
});

describe("what a task keeps of its «Empezar con IA»", () => {
  const items: Item[] = [
    { id: "1", text: "Parcial física", done: false },
    { id: "2", text: "Resumen clase", done: true, completedAt: 5 },
  ];

  it("only what says something, within its limits", () => {
    expect(
      tidyAiNotes({
        outcome: "  Un   borrador ",
        context: " Tengo el índice. \n\n\n Falta la bibliografía. ",
        approach: "plan",
        minutes: 30,
        prompt: "\n  Mi prompt,\n  con su sangría.  \n",
      })
    ).toEqual({
      outcome: "Un borrador",
      context: "Tengo el índice.\nFalta la bibliografía.",
      approach: "plan",
      minutes: 30,
      // The user's own words: only their ends are touched.
      prompt: "Mi prompt,\n  con su sangría.",
    });
    expect(tidyAiNotes({ outcome: " ", context: "\n", approach: "questions", minutes: 0, prompt: "  " })).toBeNull();
    for (const nothing of [null, undefined, "plan", 3, {}]) expect(tidyAiNotes(nothing)).toBeNull();
  });

  it("each text has its limit", () => {
    const kept = tidyAiNotes({ outcome: "a".repeat(9999), context: "b".repeat(9999), prompt: "c".repeat(9999) });
    expect(kept?.outcome).toHaveLength(MAX_OUTCOME);
    expect(kept?.context).toHaveLength(MAX_NOTES_CONTEXT);
    expect(kept?.prompt).toHaveLength(MAX_PROMPT);
  });

  it("a text is cut between two characters, never through an emoji", () => {
    const GRIN = "\u{1F600}";
    const kept = tidyAiNotes({
      outcome: `${"a".repeat(MAX_OUTCOME - 1)}${GRIN}`,
      context: `${"b".repeat(MAX_NOTES_CONTEXT - 1)}${GRIN}`,
      prompt: `${"c".repeat(MAX_PROMPT - 1)}${GRIN}`,
    });
    expect(kept?.outcome).toBe("a".repeat(MAX_OUTCOME - 1));
    expect(kept?.context).toBe("b".repeat(MAX_NOTES_CONTEXT - 1));
    expect(kept?.prompt).toBe("c".repeat(MAX_PROMPT - 1));
    // Half of one that was already there (a cut made elsewhere) isn't kept either.
    expect(tidyAiNotes({ outcome: `Un borrador${GRIN.slice(0, 1)}` })).toEqual({ outcome: "Un borrador" });
  });

  it("a task from before there was any of this keeps nothing", () => {
    expect(aiNotesOf(items[0])).toBeNull();
    expect(aiNotesOf({ ai: "yes" })).toBeNull();
    expect(aiNotesOf({ ai: { minutes: 15, extra: true } })).toEqual({ minutes: 15 });
  });

  it("is put in its task alone, and the rest of the task and of the list stay as they were", () => {
    const next = withAiNotes(items, "1", { outcome: "Un borrador", minutes: 15 });
    expect(next).toEqual([{ ...items[0], ai: { outcome: "Un borrador", minutes: 15 } }, items[1]]);
    expect(next[1]).toBe(items[1]);
    // The list it was given isn't changed.
    expect(items[0]).toEqual({ id: "1", text: "Parcial física", done: false });
    // A task that isn't in the list changes nothing.
    expect(withAiNotes(items, "9", { minutes: 15 })).toEqual(items);
  });

  it("a task with nothing left to keep has no trace of it", () => {
    const withNotes = withAiNotes(items, "2", { approach: "review" });
    expect(withNotes[1]).toEqual({ ...items[1], ai: { approach: "review" } });
    for (const nothing of [null, {}, { outcome: "  " }]) {
      const cleared = withAiNotes(withNotes, "2", nothing);
      expect(cleared[1]).toEqual(items[1]);
      expect("ai" in cleared[1]).toBe(false);
    }
  });

  it("two sets of notes are the same when they keep the same", () => {
    expect(sameAiNotes(null, null)).toBe(true);
    expect(sameAiNotes(null, {})).toBe(true);
    expect(sameAiNotes({ outcome: "Un borrador " }, { outcome: "Un borrador" })).toBe(true);
    expect(sameAiNotes({ minutes: 15 }, { minutes: 30 })).toBe(false);
    expect(sameAiNotes({ prompt: "a" }, null)).toBe(false);
    expect(sameAiNotes({ approach: "plan" }, { approach: "learn" })).toBe(false);
  });
});
