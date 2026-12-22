"use client";
import { create } from "zustand";
import type { CaptureMode, Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";
import { getWeekId, offsetWeek } from "@/app/lib/types";
import { getCellsForWeek, upsertCellFields, saveCellItems, ghostifyWeek, ghostifyAllPastWeeks } from "@/app/db/queries/cells";
import { nextCellStatus, unmarkDay } from "@/app/lib/cellStatus";
import { useTrackStore } from "@/app/store/trackStore";
import { useBossStore } from "@/app/store/bossStore";
import { toast } from "@/app/store/toastStore";

export const WEEK_LOAD_ERROR = "No se pudo cargar esta semana. Revisa tu conexión.";
const GHOSTIFY_ERROR = "No se pudieron cerrar los días vacíos de semanas pasadas.";

interface GridState {
  weekId: string;
  cells: Record<string, Cell>; // keyed by cell.id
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
  saveTasks: (trackId: string, dayIndex: number, items: Item[]) => Promise<Cell>;
  saveTasksForWeek: (trackId: string, weekId: string, dayIndex: number, items: Item[], prevStatus?: CellStatus) => Promise<Cell>;
  completeTaskCell: (trackId: string, dayIndex: number, items: Item[], reflection?: Reflection) => Promise<Cell>;
  completeSessionCell: (trackId: string, dayIndex: number, session: Session, reflection?: Reflection) => Promise<Cell>;
  unmarkCell: (trackId: string, dayIndex: number, options?: UnmarkOptions) => Promise<Cell>;
}

interface UnmarkOptions {
  /** The checklist to keep, if it was being edited. Default: the stored one. */
  items?: Item[];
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

// The latest loadWeek call: only its result counts. Comparing weeks isn't enough,
// the same week can be requested twice (a retry, or leaving it and coming back) and
// an older failure must not hide the cells a newer request loaded.
let lastLoad = 0;
// The error toast of the last failed load: a successful one takes it down.
let errorToastId: string | null = null;

export const useGridStore = create<GridState>((set, get) => ({
  weekId: getWeekId(new Date()),
  cells: {},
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

  // Checklist saves (saveCellItems) never write session or reflection. The
  // status comes from the items and the status the store knows; session-based
  // tracks keep the stored one (null).
  saveTasks: async (trackId, dayIndex, items) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const status = nextCellStatus(trackKind(trackId), cell.status, { type: "items", items });
    const updated = await saveCellItems(cell, items, status);
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },

  // `weekId` can be any week (the calendar), and the store only holds the
  // displayed week's cells: never fabricate a cell here. `prevStatus` is the
  // status the caller last saw (DayModal), for a cell the store doesn't hold.
  saveTasksForWeek: async (trackId, weekId, dayIndex, items, prevStatus) => {
    const ref = { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
    const known = get().cells[ref.id]?.status ?? prevStatus ?? "empty";
    const status = nextCellStatus(trackKind(trackId), known, { type: "items", items });
    const updated = await saveCellItems(ref, items, status);
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },

  // ActivityModal's task-based "Done": persists items, status and the optional
  // reflection in a single write. With items, the cell is done only when they
  // are all checked (the modal asks to check the pending ones first); without
  // items, completing it makes it done. The session isn't sent, so it keeps its
  // stored value.
  completeTaskCell: async (trackId, dayIndex, items, reflection) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const status = nextCellStatus(trackKind(trackId), cell.status, { type: "complete", items });
    const completedAt = status === "done" ? Date.now() : null;
    const updated = await upsertCellFields(cell, { status, completedAt, items, reflection });
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },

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
  unmarkCell: async (trackId, dayIndex, { items, clearRecord = false } = {}) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const unmarked = unmarkDay(trackKind(trackId), items ?? cell.items);
    const updated = await upsertCellFields(cell, {
      ...unmarked,
      completedAt: null,
      ...(clearRecord ? { session: null, reflection: null } : {}),
    });
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },
}));
