"use client";
import { create } from "zustand";
import type { CaptureMode, Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";
import { getWeekId, offsetWeek } from "@/app/lib/types";
import {
  getCellsForWeek,
  upsertCellFields,
  saveCellItems,
  saveCellReflection,
  ghostifyWeek,
  ghostifyAllPastWeeks,
} from "@/app/db/queries/cells";
import { nextCellStatus, unmarkDay } from "@/app/lib/cellStatus";
import { createCellWrites, type CellWrite } from "@/app/store/cellWrites";
import { useTrackStore } from "@/app/store/trackStore";
import { useBossStore } from "@/app/store/bossStore";
import { toast } from "@/app/store/toastStore";

export const WEEK_LOAD_ERROR = "No se pudo cargar esta semana. Revisa tu conexión.";
/** For whoever saves a checklist and gets a rejection: a toast, because by then the modal
 *  where the change was made may be closed. */
export const SAVE_TASKS_ERROR = "No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.";
const GHOSTIFY_ERROR = "No se pudieron cerrar los días vacíos de semanas pasadas.";

interface GridState {
  weekId: string;
  cells: Record<string, Cell>; // keyed by cell.id
  /** The cells with changes on their way to the database, by id. */
  savingCells: Readonly<Record<string, true>>;
  loading: boolean;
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
  saveTasksForWeek: (trackId: string, weekId: string, dayIndex: number, items: Item[], prevStatus?: CellStatus) => Promise<Cell>;
  /** Changes the newest checklist of a cell of any week. `cell`: as last seen, used only if
   *  the store doesn't hold it. */
  editTasks: (cell: Cell, change: (items: Item[]) => Item[]) => Promise<Cell>;
  /** Completes a day without tasks. One with pending tasks stays in progress. */
  markDayDone: (cell: Cell) => Promise<Cell>;
  /** Stores the notes, rating and metric of a day (null erases them), and nothing else. */
  saveReflection: (cell: Cell, reflection: Reflection | null) => Promise<Cell>;
  completeSessionCell: (trackId: string, dayIndex: number, session: Session, reflection?: Reflection) => Promise<Cell>;
  unmarkCell: (trackId: string, dayIndex: number, options?: UnmarkOptions) => Promise<Cell>;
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

// Every change of a day goes through here, except saving a session.
const cellWrites = createCellWrites((id, cell, saving) =>
  useGridStore.setState((s) => {
    const savingCells = { ...s.savingCells };
    if (saving) savingCells[id] = true;
    else delete savingCells[id];
    return { savingCells, cells: cell ? { ...s.cells, [id]: cell } : s.cells };
  })
);

/** The cells of `weekIds` whose changes are still on their way, for whoever has just read
 *  the `rows` of those weeks: they may not have them. */
export const getUnsavedCells = (rows: readonly Cell[], weekIds: ReadonlySet<string>): Cell[] =>
  cellWrites.overRows(rows, weekIds);

/** The newest version of a cell the store has: with the changes on their way. */
const newestCell = (id: string): Cell | undefined =>
  cellWrites.unsaved(id) ?? useGridStore.getState().cells[id];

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
    set((s) => ({ loading: true, weekId, cells: {}, loadError: s.weekId === weekId ? s.loadError : null }));
    try {
      const rows = await getCellsForWeek(weekId);
      // Guard against a newer load having taken over
      if (load !== lastLoad) return;
      const map: Record<string, Cell> = {};
      for (const c of rows) map[c.id] = c;
      // `cells` was emptied when this load started, so what it holds now was saved
      // meanwhile (the photo scanner) and may be newer than the rows read: it wins.
      // Otherwise the week would show, and later save, a checklist without it.
      set((s) => ({ cells: { ...map, ...s.cells }, loading: false, loadError: null }));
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
  // it isn't shown until its row comes back. `prevStatus` is the status the caller
  // last saw (DayModal), for that case.
  saveTasksForWeek: (trackId, weekId, dayIndex, items, prevStatus) => {
    const ref = { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
    const s = get();
    const isEmptyDay = weekId === s.weekId && !s.loading && !s.loadError;
    const known = newestCell(ref.id) ?? (isEmptyDay ? { ...ref, status: "empty" as const } : undefined);
    return cellWrites.save(known ?? { ...ref, status: prevStatus ?? "empty" }, tasksWrite(trackId, items), !!known);
  },

  editTasks: (cell, change) => {
    const newest = newestCell(cell.id) ?? cell;
    return cellWrites.save(newest, tasksWrite(cell.trackId, change(newest.items ?? [])));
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

// The rows a week load brings may have been read before a change that was on its way: for
// the cells saved while it loaded (`cells` starts empty) and the ones still to be stored,
// what the store has is newer.
useGridStore.subscribe((s, prev) => {
  if (!prev.loading || s.loading || s.loadError) return;
  const savedMeanwhile = Object.values(prev.cells).filter((c) => c.weekId === s.weekId);
  const newer = [...savedMeanwhile, ...getUnsavedCells(Object.values(s.cells), new Set([s.weekId]))];
  if (newer.length === 0) return;
  useGridStore.setState({ cells: { ...s.cells, ...Object.fromEntries(newer.map((c) => [c.id, c])) } });
});
