"use client";
import { create } from "zustand";
import type { Item, Track } from "@/app/lib/types";
import { getUserId } from "@/app/db/queries/_auth";
import { nanoid } from "@/app/lib/nanoid";
import { repeatOf, repeatsOf, weekDateKeys } from "@/app/lib/repeats";
import {
  freshOnly,
  readTrash,
  timeLeft,
  trashedItem,
  withTrashed,
  withoutTrashed,
  TRASH_HOURS,
  type TrashedFrom,
  type TrashedTask,
} from "@/app/lib/taskTrash";
import { formatDayAndMonth } from "@/app/features/calendar/dateLabels";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { useTrackStore } from "@/app/store/trackStore";

// The tasks the user deleted, kept for TRASH_HOURS on this device, each account its own.
// What can be in it and for how long is in app/lib/taskTrash.ts; here it is kept, shown
// and put back.
//
// It lives in the browser's storage and not in the database: nothing is written to
// Supabase when a task is deleted, other than the day without it. So a task deleted on
// one device is recovered on that device.

/** Where the deleted tasks of an account are kept: `${TRASH_KEY}:${userId}`. */
export const TRASH_KEY = "gridmind-task-trash-v1";
/** For how long the toast of a deleted task offers "Deshacer". */
export const UNDO_MS = 8000;

export const RESTORE_ERROR = "No se pudo recuperar la tarea. Revisa tu conexión e inténtalo de nuevo.";
export const TOO_LATE_ERROR = `Esa tarea ya no se puede recuperar: pasaron las ${TRASH_HOURS} horas.`;
export const NO_TRACK_ERROR = "Esa tarea no se puede recuperar: su track ya no existe.";

interface TaskTrashState {
  /** Newest first: the ones whose time wasn't over the last time they were looked at. */
  entries: readonly TrashedTask[];
  /** The account they are of. null until it is known: they are only in memory until then. */
  userId: string | null;
  /** The ones being put back, by id. */
  restoring: Readonly<Record<string, true>>;
  /** When `entries` was last looked at, in ms: the time each one has left is told from it. */
  checkedAt: number;
}

const EMPTY: TaskTrashState = { entries: [], userId: null, restoring: {}, checkedAt: 0 };

export const useTaskTrash = create<TaskTrashState>(() => EMPTY);

/** A task on its way back to its day. `undone`: it couldn't be stored there after all. */
export interface RestoredTask extends TrashedFrom {
  item: Item;
  index: number;
  undone?: true;
}

const restoredListeners = new Set<(task: RestoredTask) => void>();

/** Tells `listener` every task that is put back, for whoever keeps its own copy of a
 *  day's list (the calendar's DayModal): as soon as it is on its way, before the day is
 *  stored, because that copy is sent whole and a change made there meanwhile would take
 *  the task out again; and once more, `undone`, if it couldn't be stored. Returns how to
 *  stop. */
export function onTaskRestored(listener: (task: RestoredTask) => void): () => void {
  restoredListeners.add(listener);
  return () => {
    restoredListeners.delete(listener);
  };
}

const keyOf = (userId: string) => `${TRASH_KEY}:${userId}`;

/** This device's storage, or null where there is none or it is blocked. */
function deviceStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

// False once a write was refused (private mode, full): the list is then only in memory.
let storageWorks = true;

/** What the device has for an account. */
interface Stored {
  entries: TrashedTask[];
  /** The device holds something else than `entries`: tasks whose time is over, or text
   *  that can't be read. It has to be written again, so that nothing outlives its time. */
  stale: boolean;
}

function readStored(userId: string, now: number): Stored | null {
  const storage = storageWorks ? deviceStorage() : null;
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(keyOf(userId));
    const entries = readTrash(JSON.parse(raw ?? "null"), now);
    return { entries, stale: raw !== null && raw !== JSON.stringify(entries) };
  } catch {
    return { entries: [], stale: raw !== null };
  }
}

function writeStored(userId: string, entries: readonly TrashedTask[]): void {
  const storage = storageWorks ? deviceStorage() : null;
  if (!storage) return;
  try {
    if (entries.length === 0) storage.removeItem(keyOf(userId));
    else storage.setItem(keyOf(userId), JSON.stringify(entries));
  } catch {
    storageWorks = false;
  }
}

/** Takes from the device the deleted tasks whose time is over, of every account that used
 *  it: none outlives its hours because its owner didn't come back to this device. */
function sweepExpired(now: number): void {
  const storage = storageWorks ? deviceStorage() : null;
  if (!storage) return;
  try {
    const userIds: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(`${TRASH_KEY}:`)) userIds.push(key.slice(TRASH_KEY.length + 1));
    }
    for (const userId of userIds) {
      const stored = readStored(userId, now);
      if (stored?.stale) writeStored(userId, stored.entries);
    }
  } catch {
    // A storage that can't be listed: the list of each account is still cleaned when read.
  }
}

/** The same as the app opens, whoever is signed in and with nobody signed in too: then
 *  there is no list to read (hydrateTaskTrash), and nothing should outlive its hours on
 *  the device for that. */
export function sweepTaskTrash(): void {
  sweepExpired(Date.now());
}

const sameEntries = (a: readonly TrashedTask[], b: readonly TrashedTask[]) =>
  a.length === b.length && a.every((entry, i) => entry.id === b[i].id && entry.deletedAt === b[i].deletedAt);

/** Changes the list: what the device has stored first (another tab may have changed it),
 *  and then what is on screen. */
function change(update: (entries: readonly TrashedTask[], now: number) => readonly TrashedTask[]): void {
  const now = Date.now();
  const { userId, entries } = useTaskTrash.getState();
  const stored = userId ? readStored(userId, now) : null;
  const base = stored?.entries ?? freshOnly(entries, now);
  const next = update(base, now);
  if (userId && stored && (stored.stale || !sameEntries(next, stored.entries))) writeStored(userId, next);
  useTaskTrash.setState({ entries: sameEntries(next, entries) ? entries : next, checkedAt: now });
}

let hydrating: Promise<void> | null = null;

/** Reads the deleted tasks this device keeps for whoever is signed in. Never rejects:
 *  with nobody signed in there is nothing to read. */
export function hydrateTaskTrash(): Promise<void> {
  hydrating ??= (async () => {
    try {
      const userId = await getUserId();
      const state = useTaskTrash.getState();
      if (state.userId === userId) return;
      const now = Date.now();
      sweepExpired(now);
      const stored = readStored(userId, now);
      // What was deleted before the account was known goes with what the device had.
      // The tasks of another account that was signed in before never do.
      const unsaved = state.userId === null ? freshOnly(state.entries, now) : [];
      const entries = [...unsaved].reverse().reduce<readonly TrashedTask[]>(
        (all, entry) => withTrashed(all, entry, now),
        stored?.entries ?? []
      );
      useTaskTrash.setState({ userId, entries, restoring: {}, checkedAt: now });
      if (unsaved.length > 0 || stored?.stale) writeStored(userId, entries);
    } catch {
      // Nobody signed in, or the session couldn't be read: the list stays in memory.
    } finally {
      hydrating = null;
    }
  })();
  return hydrating;
}

/** Looks at the list again: takes out the tasks whose time is over, and takes in what
 *  another tab changed. */
export function refreshTaskTrash(): void {
  change((entries) => entries);
}

/** Keeps a task that has just been deleted from a day, where it was at `index`. */
export function trashTask(from: TrashedFrom, item: Item, index: number): TrashedTask {
  const entry: TrashedTask = {
    id: nanoid(),
    trackId: from.trackId,
    weekId: from.weekId,
    dayIndex: from.dayIndex,
    index: Math.max(0, index),
    item: trashedItem(item),
    deletedAt: Date.now(),
  };
  change((entries, now) => withTrashed(entries, entry, now));
  if (useTaskTrash.getState().userId === null) void hydrateTaskTrash();
  return entry;
}

/** "Borraste «…»": the text of a task, cut if it is long. */
function shortText(text: string): string {
  const clean = text.trim();
  return clean.length > 60 ? `${clean.slice(0, 57).trimEnd()}…` : clean;
}

/** What every "Borrar" of a task calls once the day is stored without it: the task is
 *  kept for a while, and a toast offers to undo it right there. */
export function taskDeleted(from: TrashedFrom, item: Item, index: number): void {
  const entry = trashTask(from, item, index);
  toast.success(`Borraste «${shortText(item.text)}».`, {
    duration: UNDO_MS,
    action: { label: "Deshacer", run: () => void restoreTrashed(entry.id) },
  });
}

/** "sábado 19 de diciembre": the day a deleted task was in. */
export function dayOf(from: Pick<TrashedFrom, "weekId" | "dayIndex">): string {
  return formatDayAndMonth(weekDateKeys(from.weekId)[from.dayIndex]);
}

/** The task as it goes back. One "en bucle" whose rule no longer gives that day would be
 *  taken out again by the rules (app/lib/repeats.ts): it goes back as a task of its own. */
function taskToRestore(entry: TrashedTask, track: Track): Item {
  const from = repeatOf(entry.item.id);
  if (!from) return entry.item;
  const rule = repeatsOf(track).find((r) => r.id === from.ruleId);
  return rule?.days.includes(entry.dayIndex) ? entry.item : { ...entry.item, id: nanoid() };
}

/** Puts a deleted task back in its day, where it was. Never rejects: what went wrong is
 *  told with a toast, and the task stays in the list to try again. Resolves to whether
 *  the task is back. */
export async function restoreTrashed(id: string): Promise<boolean> {
  const state = useTaskTrash.getState();
  if (state.restoring[id]) return false;
  const entry = state.entries.find((e) => e.id === id);
  if (!entry || timeLeft(entry, Date.now()) <= 0) {
    refreshTaskTrash();
    toast.error(TOO_LATE_ERROR);
    return false;
  }
  const tracks = useTrackStore.getState();
  const track = tracks.tracks.find((t) => t.id === entry.trackId);
  if (!track || track.archivedAt) {
    // Not loaded yet is not the same as gone.
    toast.error(tracks.status === "ready" ? NO_TRACK_ERROR : RESTORE_ERROR);
    return false;
  }

  useTaskTrash.setState((s) => ({ restoring: { ...s.restoring, [id]: true } }));
  const item = taskToRestore(entry, track);
  const restored: RestoredTask = {
    trackId: entry.trackId,
    weekId: entry.weekId,
    dayIndex: entry.dayIndex,
    item,
    index: entry.index,
  };
  const tell = (task: RestoredTask) => {
    for (const listener of restoredListeners) listener(task);
  };
  try {
    // Before the day is stored: see onTaskRestored.
    tell(restored);
    await useGridStore.getState().restoreTask(entry.trackId, entry.weekId, entry.dayIndex, item, entry.index);
    change((entries) => withoutTrashed(entries, id));
    toast.success(`«${shortText(item.text)}» volvió a ${track.name}, el ${dayOf(entry)}.`);
    return true;
  } catch (err: unknown) {
    console.error(`[taskTrash] Failed to put a task back in ${entry.trackId}_${entry.weekId}_${entry.dayIndex}:`, err);
    tell({ ...restored, undone: true });
    toast.error(RESTORE_ERROR);
    return false;
  } finally {
    useTaskTrash.setState((s) => {
      const restoring = { ...s.restoring };
      delete restoring[id];
      return { restoring };
    });
  }
}

/** Forgets the list on screen, not the one on the device: for when the page that shows it
 *  goes away (the account signed out). Whoever signs in next starts from what the device
 *  has for that account, never from the list of the one before. */
export function forgetTaskTrash(): void {
  useTaskTrash.setState(EMPTY);
}

/** For the tests: the module as it starts. */
export function resetTaskTrash(): void {
  storageWorks = true;
  hydrating = null;
  restoredListeners.clear();
  useTaskTrash.setState(EMPTY);
}
