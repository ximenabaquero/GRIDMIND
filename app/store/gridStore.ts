"use client";
import { create } from "zustand";
import type { CaptureMode, Cell, CellStatus, Session, Item, Reflection } from "@/app/lib/types";
import { getWeekId, offsetWeek, isWeekBefore } from "@/app/lib/types";
import { getCellsForWeek, upsertCellFields, saveCellItems, ghostifyWeek, ghostifyAllPastWeeks } from "@/app/db/queries/cells";
import { nextCellStatus } from "@/app/lib/cellStatus";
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
  _startupGhostDone: boolean;

  // Navigation
  goToWeek: (weekId: string) => void;
  nextWeek: () => void;
  prevWeek: () => void;

  // Cell actions
  loadWeek: (weekId: string) => Promise<void>;
  ghostifyPast: (weekId: string) => Promise<void>;
  ensureCell: (trackId: string, dayIndex: number) => Cell;
  saveTasks: (trackId: string, dayIndex: number, items: Item[]) => Promise<Cell>;
  saveTasksForWeek: (trackId: string, weekId: string, dayIndex: number, items: Item[], prevStatus?: CellStatus) => Promise<Cell>;
  completeTaskCell: (trackId: string, dayIndex: number, items: Item[], reflection?: Reflection) => Promise<Cell>;
  completeSessionCell: (trackId: string, dayIndex: number, session: Session, reflection?: Reflection) => Promise<Cell>;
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

export const useGridStore = create<GridState>((set, get) => ({
  weekId: getWeekId(new Date()),
  cells: {},
  loading: false,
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
  // un-marks it. The checklist isn't sent, so it keeps its stored value.
  completeSessionCell: async (trackId, dayIndex, session, reflection) => {
    const cell = get().ensureCell(trackId, dayIndex);
    const status = nextCellStatus("session-based", cell.status, { type: "complete" });
    const updated = await upsertCellFields(cell, { status, completedAt: Date.now(), session, reflection });
    set((s) => ({ cells: { ...s.cells, [updated.id]: updated } }));
    return updated;
  },
}));
