"use client";
import { create } from "zustand";
import type { Cell, Session, Item, Reflection } from "@/app/lib/types";
import { getWeekId, offsetWeek, isWeekBefore } from "@/app/lib/types";
import { getCellsForWeek, markCellDone, markCellEmpty, upsertCell, updateCellItems, ghostifyWeek, ghostifyAllPastWeeks } from "@/app/db/queries/cells";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { getBossForWeek } from "@/app/features/boss/bosses";
import { clearStaleBossResults } from "@/app/lib/bossResults";
import { toast } from "@/app/store/toastStore";

export const WEEK_LOAD_ERROR = "No se pudo cargar esta semana. Revisa tu conexión.";
const GHOSTIFY_ERROR = "No se pudieron cerrar los días vacíos de semanas pasadas.";

interface GridState {
  weekId: string;
  cells: Record<string, Cell>; // keyed by cell.id
  loading: boolean;
  changedWeekId: string | null; // weekId of the most recently mutated cell
  _startupGhostDone: boolean;

  // Navigation
  goToWeek: (weekId: string) => void;
  nextWeek: () => void;
  prevWeek: () => void;

  // Cell actions
  loadWeek: (weekId: string) => Promise<void>;
  ghostifyPast: (weekId: string) => Promise<void>;
  toggleCell: (trackId: string, dayIndex: number, options?: { session?: Session; reflection?: Reflection }) => Promise<void>;
  ensureCell: (trackId: string, dayIndex: number) => Cell;
  saveTasks: (trackId: string, dayIndex: number, items: Item[]) => Promise<Cell>;
  saveTasksForWeek: (trackId: string, weekId: string, dayIndex: number, items: Item[]) => Promise<Cell>;
  completeTaskCell: (trackId: string, dayIndex: number, items: Item[], reflection?: Reflection) => Promise<Cell>;
  completeSessionCell: (trackId: string, dayIndex: number, session: Session, reflection?: Reflection) => Promise<Cell>;
}

/** Session-based tracks get their status from sessions (ActivityModal), so
 *  editing their checklist items must never change it. Legacy configs may
 *  still say kind "practice" (see ActivityModal's config normalization). */
function isSessionTrack(trackId: string): boolean {
  const kind: string | undefined = useTrackStore
    .getState()
    .tracks.find((t) => t.id === trackId)?.config.kind;
  return kind === "session-based" || kind === "practice";
}

export const useGridStore = create<GridState>((set, get) => ({
  weekId: getWeekId(new Date()),
  cells: {},
  loading: false,
  changedWeekId: null,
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
      // Boss results of weeks that haven't ended are stale mid-week leftovers (B4).
      clearStaleBossResults(currentRealWeekId);
    }
    // Update weekId and clear cells immediately — UI responds at once
    set({ loading: true, weekId, cells: {} });
    try {
      const rows = await getCellsForWeek(weekId);
      // Guard against a newer navigation having taken over
      if (get().weekId !== weekId) return;
      const map: Record<string, Cell> = {};
      for (const c of rows) map[c.id] = c;
      set({ cells: map, loading: false });
    } catch (err) {
      console.error(`[gridStore] Failed to load week ${weekId}:`, err);
      // A failure of a week the user already left is not worth a toast.
      if (get().weekId === weekId) {
        set({ loading: false });
        toast.error(WEEK_LOAD_ERROR);
      }
    }
  },

  // Navigation is synchronous: weekId updates instantly, cells load in background
  goToWeek: (weekId) => {
    const currentWeekId = get().weekId;
    const todayWeekId = getWeekId(new Date());

    // Only a week that has already ended can be settled: never compute,
    // store or show the boss result of a week that is still in progress.
    const weekHasEnded = isWeekBefore(currentWeekId, todayWeekId);

    // Show boss result when navigating away from the current real week
    if (
      typeof window !== "undefined" &&
      currentWeekId === todayWeekId &&
      weekId !== currentWeekId &&
      weekHasEnded
    ) {
      const storageKey = `boss_result_${currentWeekId}`;
      if (!localStorage.getItem(storageKey)) {
        const cells = get().cells;
        const tracks = useTrackStore.getState().tracks;
        const doneCells = Object.values(cells).filter(
          (c) => c.weekId === currentWeekId && c.status === "done"
        ).length;
        const totalTarget = tracks.filter((t) => !t.archivedAt).reduce((s, t) => s + t.weeklyTarget, 0);
        if (totalTarget > 0) {
          const boss = getBossForWeek(currentWeekId);
          const pct = Math.round((doneCells / totalTarget) * 100);
          const resultData: import("@/app/lib/types").BossResultData = {
            won: pct >= 100,
            pct,
            doneCells,
            totalTarget,
            weekId: currentWeekId,
            boss,
          };
          localStorage.setItem(storageKey, JSON.stringify(resultData));
          useUIStore.getState().openBossResultModal(resultData);
        }
      }
    }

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

  // updateCellItems reads the row from the DB and only writes items/status
  // (inserting the row if it doesn't exist), so session/reflection survive.
  saveTasks: async (trackId, dayIndex, items) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const updated = await updateCellItems(cell, items, { keepStatus: isSessionTrack(trackId) });
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },

  // `weekId` can be any week (the calendar), and the store only holds the
  // displayed week's cells: never fabricate a cell here.
  saveTasksForWeek: async (trackId, weekId, dayIndex, items) => {
    const ref = { id: `${trackId}_${weekId}_${dayIndex}`, trackId, weekId, dayIndex };
    const updated = await updateCellItems(ref, items, { keepStatus: isSessionTrack(trackId) });
    set((s) => ({
      cells: { ...s.cells, [updated.id]: updated },
      changedWeekId: weekId,
    }));
    return updated;
  },

  // Persists items and forces the cell to "done" with an optional reflection,
  // in a single write. Used by ActivityModal's task-based "Done" (which means
  // "complete this activity" regardless of how many items are checked) — unlike
  // saveTasks, which derives status from the item check state.
  completeTaskCell: async (trackId, dayIndex, items, reflection) => {
    const base = get().ensureCell(trackId, dayIndex);
    if (!get().cells[base.id]) {
      await upsertCell(base);
    }
    const withItems: Cell = { ...base, items };
    const updated = await markCellDone(withItems, { reflection });
    set((s) => ({
      cells: { ...s.cells, [updated.id]: updated },
      changedWeekId: get().weekId,
    }));
    return updated;
  },

  // Forces the cell to "done" with the given session (+ optional reflection).
  // Used by ActivityModal's session save: unlike toggleCell, saving a session
  // on an already-done cell never un-marks it.
  completeSessionCell: async (trackId, dayIndex, session, reflection) => {
    const base = get().ensureCell(trackId, dayIndex);
    const updated = await markCellDone(base, { session, reflection });
    set((s) => ({
      cells: { ...s.cells, [updated.id]: updated },
      changedWeekId: get().weekId,
    }));
    return updated;
  },

  toggleCell: async (trackId, dayIndex, options) => {
    const cell = get().ensureCell(trackId, dayIndex);

    let updated: Cell;
    if (cell.status === "done") {
      updated = await markCellEmpty(cell);
    } else {
      if (!get().cells[cell.id]) {
        await upsertCell(cell);
      }
      updated = await markCellDone(cell, options);
    }

    set((s) => ({
      cells: { ...s.cells, [updated.id]: updated },
      changedWeekId: get().weekId,
    }));
  },
}));
