"use client";
import { create } from "zustand";
import type { CaptureMode, Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";
import { getDayIndexUTC, getWeekId, getWeekIdUTC, offsetWeek } from "@/app/lib/types";
import type { CellRef } from "@/app/db/queries/cells";
import {
  getCellsForWeek,
  insertDoneCells,
  upsertCellFields,
  saveCellItems,
  saveCellReflection,
  ghostifyWeek,
  ghostifyAllPastWeeks,
} from "@/app/db/queries/cells";
import { nextCellStatus, unmarkDay } from "@/app/lib/cellStatus";
import { removedRepeats, skipDay, weekDateKeys } from "@/app/lib/repeats";
import { restoreInto } from "@/app/lib/taskTrash";
import { isTrackInBossWeek } from "@/app/lib/bossResults";
import { getTodayLocal } from "@/app/lib/today";
import { createCellWrites, type CellWrite } from "@/app/store/cellWrites";
import { useTrackStore } from "@/app/store/trackStore";
import { useBossStore } from "@/app/store/bossStore";
import { bossHit, hitOf } from "@/app/store/bossHitStore";
import { toast } from "@/app/store/toastStore";

export const WEEK_LOAD_ERROR = "No se pudo cargar esta semana. Revisa tu conexión.";
/** For whoever saves a checklist and gets a rejection: a toast, because by then the modal
 *  where the change was made may be closed. */
export const SAVE_TASKS_ERROR = "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.";
/** moveTask's own toasts. The task is still in its day: */
export const MOVE_TASK_ERROR = "No se pudo mover la tarea. Revisa tu conexión e inténtalo de nuevo.";
/** ...or the move was left halfway, see moveTask. */
export const MOVE_TASK_COPIED_ERROR =
  "La tarea quedó en los dos días: no se pudo terminar de moverla. Bórrala de uno de ellos.";
const GHOSTIFY_ERROR = "No se pudieron cerrar los días vacíos de semanas pasadas.";
const REPEAT_SKIP_ERROR =
  "No se pudo guardar el cambio de la tarea en bucle: puede volver a aparecer en ese día.";

interface GridState {
  weekId: string;
  cells: Record<string, Cell>; // keyed by cell.id
  /** The cells with changes on their way to the database, by id. */
  savingCells: Readonly<Record<string, true>>;
  loading: boolean;
  /** The week whose cells are all in `cells`: the displayed one, once it has loaded. null
   *  while it loads and after a failure. Until then a day without a cell isn't known to
   *  be empty. */
  loadedWeekId: string | null;
  /** Human message when the displayed week failed to load. `cells` is then empty
   *  because it is unknown, not because the week is: don't offer its cells for
   *  editing (a checklist saved from them would replace the stored one). Kept
   *  while a retry is in flight (so the notice can show "Reintentando…"), cleared
   *  once a load succeeds or another week is opened. */
  loadError: string | null;
  _startupGhostDone: boolean;

  // Navigation
  goToWeek: (weekId: string) => void;
  nextWeek: () => void;
  prevWeek: () => void;

  // Cell actions
  /** Never rejects: a failure ends in `loadError` (plus a toast). */
  loadWeek: (weekId: string) => Promise<void>;
  /** Loads the displayed week again: what the "Reintentar" button calls. */
  retryWeek: () => Promise<void>;
  ghostifyPast: (weekId: string) => Promise<void>;
  ensureCell: (trackId: string, dayIndex: number) => Cell;
  // The changes of a day show at once in `cells` and are stored in order (cellWrites.ts).
  // They reject if they couldn't be stored, once they are undone.
  saveTasks: (trackId: string, dayIndex: number, items: Item[]) => Promise<Cell>;
  saveTasksForWeek: (
    trackId: string,
    weekId: string,
    dayIndex: number,
    items: Item[],
    prevStatus?: CellStatus,
    prevItems?: Item[]
  ) => Promise<Cell>;
  /** Changes the newest checklist of a cell of any week. `cell`: as last seen, used only if
   *  the store doesn't hold it. */
  editTasks: (cell: Cell, change: (items: Item[]) => Item[]) => Promise<Cell>;
  /** Moves a task of a track from one day to another: it leaves `fromDate` and goes to
   *  the end of `toDate`'s list, and the status of both days follows from their lists, as
   *  in any other change of a checklist. Both are calendar dates, "YYYY-MM-DD".
   *  `seen`: those two days as the caller last saw them, if it has them. The store only
   *  holds the displayed week, and a day it doesn't hold is taken from there; without it,
   *  its week is read first.
   *  Never rejects: it resolves to whether the task was moved, and a failure is undone
   *  and told with a toast. */
  moveTask: (trackId: string, fromDate: string, toDate: string, itemId: string, seen?: SeenDays) => Promise<boolean>;
  /** Puts back a task that was deleted from a day (app/lib/taskTrash.ts): where it was, or
   *  at the end of a list that is shorter now. The list is always stored,
   *  with the task once: the copy of the day here may still show a task that was deleted
   *  somewhere else (another tab shares the trash). The day can be of any week: one the
   *  store doesn't hold is read first. Rejects when the day can't be read or stored, and
   *  nothing has changed then. */
  restoreTask: (trackId: string, weekId: string, dayIndex: number, item: Item, index: number) => Promise<Cell>;
  /** Completes a day without tasks. One with pending tasks stays in progress. */
  markDayDone: (cell: Cell) => Promise<Cell>;
  /** Completes days nobody has touched (app/features/gym/gymSync.ts). One that already has a row, here or
   *  only in the database, keeps it as it is. Resolves to the days it completed. */
  completeUntouchedDays: (days: readonly (CellRef & { completedAt: number })[]) => Promise<Cell[]>;
  /** Stores the notes, rating and metric of a day (null erases them), and nothing else. */
  saveReflection: (cell: Cell, reflection: Reflection | null) => Promise<Cell>;
  completeSessionCell: (trackId: string, dayIndex: number, session: Session, reflection?: Reflection) => Promise<Cell>;
  unmarkCell: (trackId: string, dayIndex: number, options?: UnmarkOptions) => Promise<Cell>;
}

/** The two days of a move, as whoever asks for it last saw them. */
export interface SeenDays {
  from?: Cell;
  to?: Cell;
}

interface UnmarkOptions {
  /** The cell as last seen, for one of another week than the displayed one. */
  cell?: Cell;
  /** Also erase the saved session and reflection (time, BPM, notes). Only when the
   *  user asked for it: by default they stay in the cell. */
  clearRecord?: boolean;
}

/** How a track's cells are captured, which the done rule depends on
 *  (app/lib/cellStatus.ts). Legacy configs may still say kind "practice"
 *  (see ActivityModal's config normalization). */
function trackKind(trackId: string): CaptureMode {
  const kind: string | undefined = useTrackStore
    .getState()
    .tracks.find((t) => t.id === trackId)?.config.kind;
  return kind === "session-based" || kind === "practice" ? "session-based" : "task-based";
}

const dayWrites = createCellWrites((id, cell, saving) =>
  useGridStore.setState((s) => {
    const savingCells = { ...s.savingCells };
    if (saving) savingCells[id] = true;
    else delete savingCells[id];
    return { savingCells, cells: cell ? { ...s.cells, [id]: cell } : s.cells };
  })
);

/** The weekly boss feels what a change of a day gets done (bossHitStore): a task, or the
 *  whole day. Only a day of this week, of a track that is in the fight, takes HP from it. */
function tellBoss(before: Cell, after: Cell): void {
  const kind = hitOf(before, after);
  if (!kind) return;
  const today = getTodayLocal().weekId;
  const track = useTrackStore.getState().tracks.find((t) => t.id === after.trackId);
  const takesHp = kind === "day" && after.weekId === today && !!track && isTrackInBossWeek(track, today);
  bossHit(takesHp ? "day" : "task");
}

// Every change of a day goes through here, except saving a session.
const cellWrites = {
  ...dayWrites,
  /** `seenItems`: the tasks the caller last saw in a day the store doesn't know. */
  save(base: Cell, write: CellWrite, known = true, seenItems?: readonly Item[]): Promise<Cell> {
    const before = dayWrites.unsaved(base.id) ?? (known || !seenItems ? base : { ...base, items: [...seenItems] });
    tellBoss(before, write.apply(before));
    return dayWrites.save(base, write, known);
  },
};

/** The cells of `weekIds` whose changes are still on their way, for whoever has just read
 *  the `rows` of those weeks: they may not have them. */
export const getUnsavedCells = (rows: readonly Cell[], weekIds: ReadonlySet<string>): Cell[] =>
  cellWrites.overRows(rows, weekIds);

/** Resolves when no change is on its way: they are all stored, or undone. */
export const cellsSettled = (): Promise<void> => cellWrites.settled();

/** The newest version of a cell the store has: with the changes on their way. */
const newestCell = (id: string): Cell | undefined =>
  cellWrites.unsaved(id) ?? useGridStore.getState().cells[id];

/** The newest version of a cell the store has, for whoever is about to change it. */
export const getNewestCell = (id: string): Cell | undefined => newestCell(id);

/** A task "en bucle" taken out of its day (erased, or moved to another one) isn't given
 *  to that day again. Its rule is told before the day changes: nobody can plan the day in
 *  between and put the task back (app/lib/repeats.ts). */
function skipRemovedRepeats(day: CellRef, before: readonly Item[] | undefined, after: readonly Item[]): void {
  if (!before?.length) return;
  const dateKey = weekDateKeys(day.weekId)[day.dayIndex];
  const ruleIds = removedRepeats(before, after, dateKey);
  if (ruleIds.length === 0) return;
  const keepFrom = weekDateKeys(getTodayLocal().weekId)[0];
  useTrackStore
    .getState()
    .editRepeats(day.trackId, (rules) => skipDay(rules, ruleIds, { dateKey, dayIndex: day.dayIndex }, keepFrom))
    .catch((err: unknown) => {
      console.error(`[gridStore] Failed to save that ${day.id} lost a repeated task:`, err);
      toast.error(REPEAT_SKIP_ERROR);
    });
}

/** A day as far as the store can tell: the cell it holds or, for a day of the displayed
 *  week without a row, an empty one. undefined when it can't: the day is of a week it
 *  hasn't loaded, and may have content nobody has read. */
function knownDay(ref: CellRef): Cell | undefined {
  const s = useGridStore.getState();
  const isEmptyDay = ref.weekId === s.weekId && !s.loading && !s.loadError;
  return newestCell(ref.id) ?? (isEmptyDay ? { ...ref, status: "empty" } : undefined);
}

/** Where a track's day is, from its calendar date ("YYYY-MM-DD"). */
function dayRef(trackId: string, dateKey: string): CellRef {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekId = getWeekIdUTC(year, month - 1, day);
  const dayIndex = getDayIndexUTC(year, month - 1, day);
  return { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
}

/** The days of `refs`, each from the store or else from `seen` (by id). The weeks of the
 *  ones neither has are read, once the changes on their way are stored: what was read
 *  is then the newest. Rejects if they can't be read. */
async function readDays(refs: readonly CellRef[], seen: readonly (Cell | undefined)[]): Promise<Cell[]> {
  const known = (ref: CellRef) => knownDay(ref) ?? seen.find((cell) => cell?.id === ref.id);
  const unknownWeeks = new Set(refs.filter((ref) => !known(ref)).map((ref) => ref.weekId));
  if (unknownWeeks.size === 0) return refs.map((ref) => known(ref)!);

  await cellWrites.settled();
  // One query per week, as everywhere: a longer result could be cut.
  const rows = (await Promise.all([...unknownWeeks].map((weekId) => getCellsForWeek(weekId)))).flat();
  return refs.map(
    (ref) => known(ref) ?? rows.find((row) => row.id === ref.id) ?? { ...ref, status: "empty" as const }
  );
}

/** Stores a whole checklist (saveCellItems: never the session or the reflection). The
 *  status comes from the items; session-based tracks keep the stored one (null). */
function tasksWrite(trackId: string, items: Item[]): CellWrite {
  const kind = trackKind(trackId);
  const now = Date.now();
  return {
    whole: "tasks",
    apply: (cell) => {
      const status = nextCellStatus(kind, cell.status, { type: "items", items }) ?? cell.status;
      return { ...cell, items, status, completedAt: status === "done" ? cell.completedAt ?? now : undefined };
    },
    send: (cell) => saveCellItems(cell, items, kind === "session-based" ? null : cell.status),
  };
}

// The latest loadWeek call: only its result counts. Comparing weeks isn't enough,
// the same week can be requested twice (a retry, or leaving it and coming back) and
// an older failure must not hide the cells a newer request loaded.
let lastLoad = 0;
// The error toast of the last failed load: a successful one takes it down.
let errorToastId: string | null = null;

export const useGridStore = create<GridState>((set, get) => ({
  weekId: getWeekId(new Date()),
  cells: {},
  savingCells: {},
  loading: false,
  loadedWeekId: null,
  loadError: null,
  _startupGhostDone: false,

  ghostifyPast: async (weekId) => {
    await ghostifyWeek(weekId);
    // No store update needed: the user has already navigated away.
    // Cells reload fresh from DB the next time this week is visited.
  },

  loadWeek: async (weekId) => {
    const currentRealWeekId = getWeekId(new Date());
    if (!get()._startupGhostDone) {
      set({ _startupGhostDone: true });
      ghostifyAllPastWeeks(currentRealWeekId).catch((err) => {
        console.error("[gridStore] Failed to ghostify past weeks:", err);
        toast.error(GHOSTIFY_ERROR);
        // Try again on the next week load instead of never for this session.
        set({ _startupGhostDone: false });
      });
    }
    // Settles the boss of every finished week, from the cells. A no-op after the first
    // load unless the real week rolled over meanwhile; reports its own errors.
    useBossStore.getState().sync();
    // Update weekId and clear cells immediately — UI responds at once
    const load = ++lastLoad;
    set((s) => ({
      loading: true,
      loadedWeekId: null,
      weekId,
      cells: {},
      loadError: s.weekId === weekId ? s.loadError : null,
    }));
    try {
      const rows = await getCellsForWeek(weekId);
      // Guard against a newer load having taken over
      if (load !== lastLoad) return;
      // The rows may have been read before a change that was on its way, and the week
      // would show, and later save, a checklist without it. So what the store has wins:
      // the cells saved meanwhile (`cells` was emptied when this load started) and the
      // ones still to be stored.
      const byId = (list: readonly Cell[]) => Object.fromEntries(list.map((c) => [c.id, c]));
      const unsaved = getUnsavedCells(rows, new Set([weekId]));
      set((s) => ({
        cells: { ...byId(rows), ...s.cells, ...byId(unsaved) },
        loading: false,
        loadedWeekId: weekId,
        loadError: null,
      }));
      if (errorToastId) toast.dismiss(errorToastId);
      errorToastId = null;
    } catch (err) {
      console.error(`[gridStore] Failed to load week ${weekId}:`, err);
      // A failure of a week the user already left is not worth a toast.
      if (load !== lastLoad) return;
      set({ loading: false, loadError: WEEK_LOAD_ERROR });
      errorToastId = toast.error(WEEK_LOAD_ERROR);
    }
  },

  retryWeek: () => get().loadWeek(get().weekId),

  // Navigation is synchronous: weekId updates instantly, cells load in background
  goToWeek: (weekId) => {
    // loadWeek reports its own errors; this only catches the unexpected.
    get().loadWeek(weekId).catch((err) => {
      console.error(`[gridStore] Failed to load week ${weekId}:`, err);
      toast.error(WEEK_LOAD_ERROR);
    });
  },

  nextWeek: () => {
    get().goToWeek(offsetWeek(get().weekId, 1));
  },

  prevWeek: () => {
    get().goToWeek(offsetWeek(get().weekId, -1));
  },

  ensureCell: (trackId, dayIndex) => {
    const { weekId, cells } = get();
    const id = `${trackId}_${weekId}_${dayIndex}`;
    if (cells[id]) return cells[id];
    return {
      id,
      trackId,
      weekId,
      dayIndex,
      status: "empty",
    };
  },

  // Every save below is one atomic write (see app/db/queries/cells.ts): no
  // read of the row first, and only the columns it decides are written.

  // Every status comes from the done rule (nextCellStatus).

  saveTasks: (trackId, dayIndex, items) => get().saveTasksForWeek(trackId, get().weekId, dayIndex, items),

  // `weekId` can be any week (the calendar), and the store only holds the
  // displayed week's cells: one that isn't there may have content nobody read, so
  // it isn't shown until its row comes back. `prevStatus` and `prevItems` are the status
  // and the list the caller last saw (DayModal), for that case.
  saveTasksForWeek: (trackId, weekId, dayIndex, items, prevStatus, prevItems) => {
    const ref = { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
    const known = knownDay(ref);
    // What was taken out is told by the list the caller started from, when it gives one.
    // The store's may have tasks "en bucle" that are only shown (repeatSync.ts): a caller
    // that never saw them (the scanner reads the stored day) didn't take them out.
    skipRemovedRepeats(ref, prevItems ?? known?.items, items);
    return cellWrites.save(known ?? { ...ref, status: prevStatus ?? "empty" }, tasksWrite(trackId, items), !!known, prevItems);
  },

  editTasks: (cell, change) => {
    const newest = newestCell(cell.id) ?? cell;
    const items = change(newest.items ?? []);
    skipRemovedRepeats(newest, newest.items, items);
    return cellWrites.save(newest, tasksWrite(cell.trackId, items));
  },

  // A move is two writes, one per cell, and nothing makes them a single transaction. So
  // the task is only taken out of a day once the other one is known to have it stored:
  // whatever fails, it is left where it was or, at worst, in both days, never in neither.
  //  0. Both days have to be known (readDays). If they can't be read, nothing is written.
  //  1. It is added to the destination. If that fails, the origin wasn't touched.
  //  2. It is taken out of the origin. If that fails, the move is undone:
  //  3. the origin is stored again as it was (a write can fail after being stored, when
  //     only its answer is lost: without this, step 4 could erase the only copy left),
  //  4. and then the task is taken out of the destination.
  // If 3 or 4 fail too, the task stays in both days and the toast says so. Moving it
  // again to the same day finishes the move: it isn't added twice.
  // Each write goes through the queue of its cell, so it starts from the newest list of
  // that day and a change made there meanwhile isn't lost.
  moveTask: async (trackId, fromDate, toDate, itemId, seen = {}) => {
    if (fromDate === toDate) return false;
    const { editTasks } = get();
    const has = (items: Item[] | undefined) => !!items?.some((item) => item.id === itemId);
    const without = (items: Item[]) => items.filter((item) => item.id !== itemId);

    const days = await readDays([dayRef(trackId, fromDate), dayRef(trackId, toDate)], [seen.from, seen.to]).catch(
      (err: unknown) => {
        console.error(`[gridStore] Failed to read the days of a move (${trackId}, ${fromDate} to ${toDate}):`, err);
        return null;
      }
    );
    if (!days) {
      toast.error(MOVE_TASK_ERROR);
      return false;
    }
    const [from, to] = days;
    const task = from.items?.find((item) => item.id === itemId);
    if (!task) return false;

    try {
      await editTasks(to, (items) => (has(items) ? items : [...items, task]));
    } catch (err) {
      console.error(`[gridStore] Failed to move a task to ${to.id}:`, err);
      toast.error(MOVE_TASK_ERROR);
      return false;
    }
    try {
      await editTasks(from, without);
      return true;
    } catch (err) {
      console.error(`[gridStore] Failed to take a moved task out of ${from.id}:`, err);
    }
    try {
      const kind = trackKind(from.trackId);
      const origin = await cellWrites.save(newestCell(from.id) ?? from, {
        whole: "tasks",
        apply: (cell) => cell,
        send: (cell) => saveCellItems(cell, cell.items ?? [], kind === "session-based" ? null : cell.status),
      });
      // Taken out by a later change of that day, which was stored: the move is done.
      if (!has(origin.items)) return true;
      await editTasks(to, without);
      toast.error(MOVE_TASK_ERROR);
    } catch (err) {
      console.error(`[gridStore] Failed to undo the move of a task from ${from.id} to ${to.id}:`, err);
      toast.error(MOVE_TASK_COPIED_ERROR);
    }
    return false;
  },

  restoreTask: async (trackId, weekId, dayIndex, item, index) => {
    const ref = { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
    const [day] = await readDays([ref], []);
    // Never taken for done because this copy of the day has the task: the copy may be
    // older than what is stored. The list goes whole, with the task once (restoreInto).
    return get().editTasks(day, (items) => restoreInto(items, item, index));
  },

  // The checklist isn't sent: if the day got tasks somewhere else, they are not lost.
  markDayDone: (cell) => {
    const now = Date.now();
    return cellWrites.save(newestCell(cell.id) ?? cell, {
      apply: (c) => {
        const status = nextCellStatus("task-based", c.status, { type: "complete", items: c.items });
        return { ...c, status, completedAt: status === "done" ? c.completedAt ?? now : undefined };
      },
      send: (c) => upsertCellFields(c, { status: c.status, completedAt: c.completedAt ?? null }),
    });
  },

  completeUntouchedDays: async (days) => {
    const untouched = days.filter((day) => !newestCell(day.id));
    if (untouched.length === 0) return [];
    // What the user does to a day meanwhile is newer than what arrives here.
    const show = (list: readonly Cell[]) => {
      const news = list.filter((cell) => !newestCell(cell.id));
      if (news.length > 0) set((s) => ({ cells: { ...s.cells, ...Object.fromEntries(news.map((c) => [c.id, c])) } }));
    };
    const added = await insertDoneCells(untouched);
    show(added);
    const today = getTodayLocal().weekId;
    const completed = added.filter((cell) => newestCell(cell.id)?.status === "done");
    const hit = completed.find((cell) => cell.weekId === today);
    if (hit) tellBoss({ ...hit, status: "empty" }, hit);

    // The others have a row this page didn't know (another tab or device wrote it): it is
    // shown as it is. Failing to read it changes nothing, the week will bring it.
    const others = untouched.filter((day) => !added.some((cell) => cell.id === day.id));
    const weekIds = [...new Set(others.map((day) => day.weekId))];
    try {
      const rows = (await Promise.all(weekIds.map((weekId) => getCellsForWeek(weekId)))).flat();
      show(rows.filter((row) => others.some((day) => day.id === row.id)));
    } catch (err) {
      console.error("[gridStore] Failed to read the days that were already stored:", err);
    }
    return completed;
  },

  saveReflection: (cell, reflection) =>
    cellWrites.save(newestCell(cell.id) ?? cell, {
      whole: "reflection",
      apply: (c) => ({ ...c, reflection: reflection ?? undefined }),
      send: (c) => saveCellReflection(c, reflection),
    }),

  // ActivityModal's session save: the cell is done with the given session
  // (+ optional reflection); saving a session on an already-done cell never
  // un-marks it (that is unmarkCell). The checklist isn't sent, so it keeps its
  // stored value.
  completeSessionCell: async (trackId, dayIndex, session, reflection) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const status = nextCellStatus("session-based", cell.status, { type: "complete" });
    tellBoss(cell, { ...cell, status });
    const updated = await upsertCellFields(cell, { status, completedAt: Date.now(), session, reflection });
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },

  // "Desmarcar día": the cell stops being done (see unmarkDay for what it becomes).
  // Streaks, the weekly summary, the boss and the calendar follow from the changed cell.
  unmarkCell: (trackId, dayIndex, { cell, clearRecord = false } = {}) => {
    const target = cell ?? get().ensureCell(trackId, dayIndex);
    const kind = trackKind(trackId);
    return cellWrites.save(newestCell(target.id) ?? target, {
      apply: (c) => ({
        ...c,
        ...unmarkDay(kind, c.items),
        completedAt: undefined,
        ...(clearRecord ? { session: undefined, reflection: undefined } : {}),
      }),
      send: (c) =>
        upsertCellFields(c, {
          status: c.status,
          completedAt: null,
          items: kind === "task-based" && c.items?.length ? c.items : undefined,
          ...(clearRecord ? { session: null, reflection: null } : {}),
        }),
    });
  },
}));
