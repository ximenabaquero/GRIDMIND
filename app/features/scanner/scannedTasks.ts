import { splitGraphemes } from "@/app/lib/graphemes";
import { isDateKey, isRecord } from "./scanPayload";
import type { ScanTrack } from "./scanPayload";

// Reading the model's answer. It is untrusted: the picture may say anything
// (even instructions for the model), so every field is checked here and nothing
// is stored until the user has reviewed it.

export const MAX_TASKS = 60;
export const MAX_TASK_TEXT_LENGTH = 200;

export interface ScannedTask {
  text: string;
  trackId: string;
  /** "YYYY-MM-DD" */
  date: string;
  done: boolean;
}

/** One line, without control or text-direction characters, cut to the maximum length. */
export function cleanTaskText(text: string): string {
  const line = text
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  return splitGraphemes(line).slice(0, MAX_TASK_TEXT_LENGTH).join("").trim();
}

/** Where a task goes when its track is unclear: the first task-based one, or else the first. */
export function fallbackTrackId(tracks: readonly ScanTrack[]): string {
  return (tracks.find((t) => t.kind === "task-based") ?? tracks[0]).id;
}

/** Turns the raw tasks into valid ones: an unknown track falls back
 *  (fallbackTrackId), a malformed date is today, tasks without text are dropped
 *  and so are repeated ones (same text, track and day). `tracks` can't be empty. */
export function sanitizeTasks(
  raw: readonly unknown[],
  { tracks, todayLocal }: { tracks: readonly ScanTrack[]; todayLocal: string }
): ScannedTask[] {
  const trackIds = new Set(tracks.map((t) => t.id));
  const tasks = new Map<string, ScannedTask>();
  for (const item of raw) {
    if (tasks.size === MAX_TASKS) break;
    if (!isRecord(item) || typeof item.text !== "string") continue;
    const text = cleanTaskText(item.text);
    if (!text) continue;
    const trackId =
      typeof item.trackId === "string" && trackIds.has(item.trackId) ? item.trackId : fallbackTrackId(tracks);
    const date = isDateKey(item.date) ? item.date : todayLocal;
    const key = JSON.stringify([text.toLocaleLowerCase("es"), trackId, date]);
    if (!tasks.has(key)) tasks.set(key, { text, trackId, date, done: item.done === true });
  }
  return [...tasks.values()];
}

/** What came out of a generateContent answer. */
export type ModelAnswer =
  | { kind: "tasks"; tasks: unknown[] }
  /** Google refused the picture or its text (safety, copied text…). */
  | { kind: "blocked"; reason: string }
  /** The answer was cut before the end: its JSON is incomplete. */
  | { kind: "truncated" }
  | { kind: "malformed" };

const BLOCKED_FINISH_REASONS = ["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"];

/** Reads the JSON body of generateContent, whose text is itself the JSON we asked for. */
export function readModelAnswer(body: unknown): ModelAnswer {
  if (!isRecord(body)) return { kind: "malformed" };
  if (isRecord(body.promptFeedback) && typeof body.promptFeedback.blockReason === "string") {
    return { kind: "blocked", reason: body.promptFeedback.blockReason };
  }
  const candidate: unknown = Array.isArray(body.candidates) ? body.candidates[0] : undefined;
  if (!isRecord(candidate)) return { kind: "malformed" };
  const { finishReason, content } = candidate;
  if (typeof finishReason === "string" && BLOCKED_FINISH_REASONS.includes(finishReason)) {
    return { kind: "blocked", reason: finishReason };
  }
  if (finishReason === "MAX_TOKENS") return { kind: "truncated" };

  const parts: unknown[] = isRecord(content) && Array.isArray(content.parts) ? content.parts : [];
  const text = parts
    .map((part) => (isRecord(part) && part.thought !== true && typeof part.text === "string" ? part.text : ""))
    .join("");
  try {
    const answer: unknown = JSON.parse(text);
    if (isRecord(answer) && Array.isArray(answer.tasks)) return { kind: "tasks", tasks: answer.tasks };
  } catch {
    // Not JSON: malformed.
  }
  return { kind: "malformed" };
}
