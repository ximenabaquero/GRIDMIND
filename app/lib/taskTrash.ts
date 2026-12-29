import type { Item } from "./types";
import { aiNotesOf } from "./aiAssist";

// The tasks the user deleted, for a while: a deleted task can be put back where it was
// during TRASH_HOURS. They are kept on the device (app/features/task-trash/trashStore.ts),
// never in the database: a day's checklist only has the tasks that are in it.
//
// A task with files is never here: it can't be deleted until its files are taken out.

/** For how long a deleted task can be recovered. */
export const TRASH_HOURS = 12;
export const TRASH_MS = TRASH_HOURS * 60 * 60 * 1000;
/** The most deleted tasks kept: past that, the oldest ones go. */
export const MAX_TRASHED = 50;
/** The longest text kept for a task. The app sets no limit to what a task says: this one
 *  only keeps a broken value from filling the device. */
const MAX_TEXT_LENGTH = 20_000;

const WEEK_ID = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;
/** An id, whoever made it (tasks of every age are recovered): short, and of printable characters. */
function isId(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 200) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

/** A deleted task, and where it was. */
export interface TrashedTask {
  /** Of this entry, not of the task. */
  id: string;
  trackId: string;
  weekId: string;
  dayIndex: number; // 0 = Monday … 6 = Sunday
  /** Its place in the list of its day. */
  index: number;
  item: Item;
  /** When it was deleted, in ms. */
  deletedAt: number;
}

/** Where a task was: the day of a track. */
export type TrashedFrom = Pick<TrashedTask, "trackId" | "weekId" | "dayIndex">;

/** How long a deleted task can still be recovered, in ms. 0 or less: no longer. */
export function timeLeft(entry: Pick<TrashedTask, "deletedAt">, now: number): number {
  return entry.deletedAt + TRASH_MS - now;
}

/** `entries` without the ones whose time is over. Returns `entries` itself if none is. */
export function freshOnly(entries: readonly TrashedTask[], now: number): readonly TrashedTask[] {
  return entries.every((entry) => timeLeft(entry, now) > 0) ? entries : entries.filter((entry) => timeLeft(entry, now) > 0);
}

const sameTask = (a: TrashedTask, b: TrashedTask) =>
  a.trackId === b.trackId && a.weekId === b.weekId && a.dayIndex === b.dayIndex && a.item.id === b.item.id;

/** `entries` with one more, newest first. A task deleted again (after being recovered)
 *  is kept once, as it was deleted last. */
export function withTrashed(entries: readonly TrashedTask[], entry: TrashedTask, now: number): TrashedTask[] {
  const others = freshOnly(entries, now).filter((other) => other.id !== entry.id && !sameTask(other, entry));
  return [entry, ...others].slice(0, MAX_TRASHED);
}

/** `entries` without the one called `id`. Returns `entries` itself if it isn't there. */
export function withoutTrashed(entries: readonly TrashedTask[], id: string): readonly TrashedTask[] {
  return entries.some((entry) => entry.id === id) ? entries.filter((entry) => entry.id !== id) : entries;
}

/** The list of a day with a deleted task back in its place, or at the end if the list is
 *  shorter now. Returns `items` itself when the task is already there. */
export function restoreInto(items: Item[], item: Item, index: number): Item[] {
  if (items.some((other) => other.id === item.id)) return items;
  const at = Math.min(Math.max(index, 0), items.length);
  return [...items.slice(0, at), item, ...items.slice(at)];
}

/** "quedan 11 h 20 min", "quedan 3 h", "quedan 5 min", "queda 1 min", "queda menos de 1 min". */
export function timeLeftLabel(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "queda menos de 1 min";
  if (minutes < 60) return minutes === 1 ? "queda 1 min" : `quedan ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const verb = hours === 1 && rest === 0 ? "queda" : "quedan";
  return rest === 0 ? `${verb} ${hours} h` : `${verb} ${hours} h ${rest} min`;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;

/** A task as the trash keeps it: its text, whether it was done and when. Never files. */
function readItem(value: unknown): Item | null {
  if (!isObject(value)) return null;
  const { id, text, done, completedAt } = value;
  if (!isId(id)) return null;
  if (typeof text !== "string" || text.trim() === "" || text.length > MAX_TEXT_LENGTH) return null;
  if (typeof done !== "boolean") return null;
  const item: Item = { id, text, done };
  if (typeof completedAt === "number" && Number.isFinite(completedAt)) item.completedAt = completedAt;
  const ai = aiNotesOf(value);
  if (ai) item.ai = ai;
  return item;
}

function readEntry(value: unknown, now: number): TrashedTask | null {
  if (!isObject(value)) return null;
  const { id, trackId, weekId, dayIndex, index, deletedAt } = value;
  if (!isId(id) || !isId(trackId)) return null;
  if (typeof weekId !== "string" || !WEEK_ID.test(weekId)) return null;
  if (!isCount(dayIndex, 6) || !isCount(index, 10_000)) return null;
  if (typeof deletedAt !== "number" || !Number.isFinite(deletedAt)) return null;
  const item = readItem(value.item);
  if (!item) return null;
  // A date ahead of the clock (the clock was changed) gives no more than the usual time.
  return { id, trackId, weekId, dayIndex, index, item, deletedAt: Math.min(deletedAt, now) };
}

/** The deleted tasks found in storage, newest first: only the well-formed ones whose time
 *  isn't over. Anything else (nothing saved, a value of another version, text someone
 *  wrote there) is left out. */
export function readTrash(saved: unknown, now: number): TrashedTask[] {
  if (!Array.isArray(saved)) return [];
  const entries: TrashedTask[] = [];
  const seen = new Set<string>();
  for (const value of saved) {
    const entry = readEntry(value, now);
    if (!entry || seen.has(entry.id) || timeLeft(entry, now) <= 0) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries.sort((a, b) => b.deletedAt - a.deletedAt).slice(0, MAX_TRASHED);
}

/** A task as it is put in the trash: without what the trash doesn't keep. */
export function trashedItem(item: Item): Item {
  const kept: Item = { id: item.id, text: item.text, done: item.done };
  if (item.completedAt !== undefined) kept.completedAt = item.completedAt;
  // What the user wrote in its "Empezar con IA" comes back with it (its files don't: they
  // are deleted with the task).
  const ai = aiNotesOf(item);
  if (ai) kept.ai = ai;
  return kept;
}
