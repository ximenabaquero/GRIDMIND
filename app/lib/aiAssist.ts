import type { AiAssistConfig, Item, TaskAiNotes, Track, TrackConfig } from "@/app/lib/types";
import { cutText } from "@/app/lib/graphemes";
import { isTaskTrack } from "@/app/lib/repeats";

// "Asistencia con IA": what a track says about it (its form) and what a task keeps of its
// "Empezar con IA". Only data and its limits: the prompt is written in
// app/features/ai-start/startPrompt.ts, and no model is asked for anything.

/** The kinds of help a prompt can ask for. `hint` is what the selector says of each. */
export const AI_APPROACHES = [
  { id: "first-step", name: "Primer paso", hint: "Una acción concreta e inmediata para comenzar." },
  { id: "plan", name: "Plan de ejecución", hint: "La tarea en pasos accionables, con su tiempo estimado." },
  { id: "learn", name: "Aprender y comprender", hint: "Lo que necesitas saber para abordar la tarea." },
  { id: "unblock", name: "Desbloquearme", hint: "Qué puede frenarte y cómo superarlo." },
  { id: "review", name: "Revisión crítica", hint: "Evaluar un trabajo que ya tienes y qué mejorar." },
] as const;

export type AiApproach = (typeof AI_APPROACHES)[number]["id"];

/** The one a track starts with while its form says no other. */
export const DEFAULT_APPROACH: AiApproach = "first-step";

export function isAiApproach(value: unknown): value is AiApproach {
  return AI_APPROACHES.some((approach) => approach.id === value);
}

/** The longest texts that are kept. */
export const MAX_GOAL = 200;
export const MAX_TRACK_CONTEXT = 600;
export const MAX_INSTRUCTIONS = 600;
export const MAX_OUTCOME = 300;
export const MAX_NOTES_CONTEXT = 1500;
export const MAX_PROMPT = 8000;

/** The times the window offers, in minutes, and the longest one that can be typed. */
export const TIME_PRESETS = [5, 15, 30, 60] as const;
export const MAX_MINUTES = 600;

// Every text is cut between two characters (cutText): half an emoji at the limit would be
// kept in the task, and would stop the prompt from going in an address.

/** One line, without the spaces around it. */
function oneLine(value: unknown, max: number): string {
  return typeof value === "string" ? cutText(value.replace(/\s+/g, " ").trim(), max).trim() : "";
}

/** Several lines, without empty ones in a row. */
function someLines(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const tidy = value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return cutText(tidy, max).trim();
}

/** A whole number of minutes that can be kept, or undefined. */
export function minutesOf(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const minutes = Math.round(value);
  return minutes >= 1 && minutes <= MAX_MINUTES ? minutes : undefined;
}

// ── The track ────────────────────────────────────────────────────────────────

/** What a track's form says of the help with AI. Each text is "" when it wasn't written. */
export interface AiAssistSettings {
  goal: string;
  context: string;
  instructions: string;
  approach: AiApproach;
}

/** Whether the tasks of a track offer "Empezar con IA": the user asked for it in the
 *  track's form, and the track is one with tasks. */
export function hasAiAssist(track: Pick<Track, "config" | "archivedAt">): boolean {
  return isTaskTrack(track) && track.config.aiAssist?.on === true;
}

/** What the track says, tidied: whatever is stored (an older version, a value written by
 *  hand) gives texts within their limits and a kind of help that exists. */
export function aiSettingsOf(track: Pick<Track, "config">): AiAssistSettings {
  const saved: Partial<AiAssistConfig> = track.config.aiAssist ?? {};
  return {
    goal: oneLine(saved.goal, MAX_GOAL),
    context: someLines(saved.context, MAX_TRACK_CONTEXT),
    instructions: someLines(saved.instructions, MAX_INSTRUCTIONS),
    approach: isAiApproach(saved.approach) ? saved.approach : DEFAULT_APPROACH,
  };
}

/** `config` with the help with AI on or off. What was written is kept while it is off, to
 *  find it there when it is turned on again; a config with nothing of it has no trace. */
export function withAiAssist(config: TrackConfig, on: boolean, settings: Partial<AiAssistSettings>): TrackConfig {
  const next: TrackConfig = { ...config };
  delete next.aiAssist;
  const goal = oneLine(settings.goal, MAX_GOAL);
  const context = someLines(settings.context, MAX_TRACK_CONTEXT);
  const instructions = someLines(settings.instructions, MAX_INSTRUCTIONS);
  const approach = isAiApproach(settings.approach) && settings.approach !== DEFAULT_APPROACH ? settings.approach : "";
  if (!on && !goal && !context && !instructions && !approach) return next;
  next.aiAssist = {
    on,
    ...(goal && { goal }),
    ...(context && { context }),
    ...(instructions && { instructions }),
    ...(approach && { approach }),
  };
  return next;
}

// ── The task ─────────────────────────────────────────────────────────────────

/** `notes` as they are kept: only what says something, within its limits. Null when
 *  nothing does. */
export function tidyAiNotes(notes: unknown): TaskAiNotes | null {
  if (typeof notes !== "object" || notes === null) return null;
  const { outcome, context, approach, minutes, prompt } = notes as Record<string, unknown>;
  const kept: TaskAiNotes = {};
  const outcomeText = oneLine(outcome, MAX_OUTCOME);
  if (outcomeText) kept.outcome = outcomeText;
  const contextText = someLines(context, MAX_NOTES_CONTEXT);
  if (contextText) kept.context = contextText;
  if (isAiApproach(approach)) kept.approach = approach;
  const time = minutesOf(minutes);
  if (time !== undefined) kept.minutes = time;
  // The user's own prompt is kept as typed: only its ends and its length are touched.
  const promptText = typeof prompt === "string" ? cutText(prompt.trim(), MAX_PROMPT).trim() : "";
  if (promptText) kept.prompt = promptText;
  return Object.keys(kept).length > 0 ? kept : null;
}

/** What a task keeps of its "Empezar con IA"; null for one that keeps nothing (every task
 *  from before there was such a thing). */
export function aiNotesOf(item: { ai?: unknown }): TaskAiNotes | null {
  return tidyAiNotes(item.ai);
}

/** `items` with the task `itemId` keeping `notes`. A task with nothing to keep has no trace. */
export function withAiNotes(items: Item[], itemId: string, notes: TaskAiNotes | null): Item[] {
  const kept = tidyAiNotes(notes);
  return items.map((item) => {
    if (item.id !== itemId) return item;
    const rest: Item = { ...item };
    delete rest.ai;
    return kept ? { ...rest, ai: kept } : rest;
  });
}

/** Whether two sets of notes keep the same. */
export function sameAiNotes(a: TaskAiNotes | null, b: TaskAiNotes | null): boolean {
  const left = tidyAiNotes(a);
  const right = tidyAiNotes(b);
  const keys = ["outcome", "context", "approach", "minutes", "prompt"] as const;
  return keys.every((key) => left?.[key] === right?.[key]);
}
