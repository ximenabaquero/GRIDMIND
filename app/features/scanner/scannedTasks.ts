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

/** The track of an id from the answer. Claude may change the capitals of the ids in the schema. */
function matchTrackId(id: unknown, tracks: readonly ScanTrack[]): string | undefined {
  if (typeof id !== "string") return undefined;
  const track =
    tracks.find((t) => t.id === id) ?? tracks.find((t) => t.id.toLowerCase() === id.toLowerCase());
  return track?.id;
}

/** Turns the raw tasks into valid ones: an unknown track falls back
 *  (fallbackTrackId), a malformed date is today, tasks without text are dropped
 *  and so are repeated ones (same text, track and day). `tracks` can't be empty. */
export function sanitizeTasks(
  raw: readonly unknown[],
  { tracks, todayLocal }: { tracks: readonly ScanTrack[]; todayLocal: string }
): ScannedTask[] {
  const tasks = new Map<string, ScannedTask>();
  for (const item of raw) {
    if (tasks.size === MAX_TASKS) break;
    if (!isRecord(item) || typeof item.text !== "string") continue;
    const text = cleanTaskText(item.text);
    if (!text) continue;
    const trackId = matchTrackId(item.trackId, tracks) ?? fallbackTrackId(tracks);
    const date = isDateKey(item.date) ? item.date : todayLocal;
    const key = JSON.stringify([text.toLocaleLowerCase("es"), trackId, date]);
    if (!tasks.has(key)) tasks.set(key, { text, trackId, date, done: item.done === true });
  }
  return [...tasks.values()];
}

/** What came out of an answer of the Messages API. */
export type ModelAnswer =
  | { kind: "tasks"; tasks: unknown[] }
  /** Claude declined to read the picture. `reason` is the category, if it gave one. */
  | { kind: "blocked"; reason: string }
  /** The answer was cut before the end: its JSON is incomplete. */
  | { kind: "truncated" }
  | { kind: "malformed" };

/** Reads the JSON body of a Messages API answer, whose text is itself the JSON we asked for. */
export function readModelAnswer(body: unknown): ModelAnswer {
  if (!isRecord(body)) return { kind: "malformed" };
  if (body.stop_reason === "refusal") {
    const category = isRecord(body.stop_details) ? body.stop_details.category : undefined;
    return { kind: "blocked", reason: typeof category === "string" ? category : "refusal" };
  }
  if (body.stop_reason === "max_tokens") return { kind: "truncated" };
  // With any other reason the text may not follow the schema.
  if (body.stop_reason !== "end_turn") return { kind: "malformed" };

  // The answer may begin with "thinking" blocks.
  const blocks: unknown[] = Array.isArray(body.content) ? body.content : [];
  const text = blocks
    .map((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("");
  try {
    const answer: unknown = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
    if (isRecord(answer) && Array.isArray(answer.tasks)) return { kind: "tasks", tasks: answer.tasks };
  } catch {
    // Not JSON: malformed.
  }
  return { kind: "malformed" };
}
