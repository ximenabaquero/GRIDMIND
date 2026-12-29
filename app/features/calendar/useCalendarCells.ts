"use client";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import type { Cell, Track, Task, CellStatus } from "@/app/lib/types";
import { getWeekIdUTC, getWeekDates } from "@/app/lib/types";
import { getCellsForWeeks } from "@/app/db/queries/cells";
import { changedCells, overlayCells } from "@/app/lib/cellOverlay";
import { projectCells } from "@/app/lib/repeats";
import { getTodayLocal } from "@/app/lib/today";
import { useTrackStore } from "@/app/store/trackStore";
import { getUnsavedCells, useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";
import { getMonthStatus } from "./monthStatus";
import type { SettledLoad } from "./monthStatus";

export const MONTH_LOAD_ERROR = "No se pudo cargar el calendario de este mes. Revisa tu conexión.";

export interface DayTask {
  task: Task;
  cell: Cell;
  track: Track;
}

export interface DayStatus {
  track: Track;
  status: CellStatus;
}

export type DayTaskMap = Record<string, DayTask[]>; // key: "YYYY-MM-DD"
export type DayStatusMap = Record<string, DayStatus[]>;

function getWeekIdsForMonth(year: number, month: number): string[] {
  const weekIds = new Set<string>();
  const current = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  // Walk from start to end of month, one week at a time
  while (current <= lastDay) {
    const y = current.getUTCFullYear(), m = current.getUTCMonth(), d = current.getUTCDate();
    weekIds.add(getWeekIdUTC(y, m, d));
    current.setUTCDate(current.getUTCDate() + 7);
  }
  // Ensure the last day's week is included
  const y = lastDay.getUTCFullYear(), m = lastDay.getUTCMonth(), d = lastDay.getUTCDate();
  weekIds.add(getWeekIdUTC(y, m, d));
  return Array.from(weekIds);
}

/** The cells of the weeks a month shows, by id. */
interface MonthCells {
  weekIds: ReadonlySet<string>;
  cells: Readonly<Record<string, Cell>>;
}

/** Applies changed cells to the month: only cells of its weeks belong to it. */
function applyToMonth(month: MonthCells, changed: Cell[]): MonthCells {
  const cells = overlayCells(month.cells, changed, (c) => (month.weekIds.has(c.weekId) ? c : null));
  return cells === month.cells ? month : { ...month, cells };
}

function buildDayMaps(cells: Iterable<Cell>, tracks: Track[]): { dayTaskMap: DayTaskMap; dayStatusMap: DayStatusMap } {
  const trackById = Object.fromEntries(tracks.map((t) => [t.id, t]));
  const taskMap: DayTaskMap = {};
  const statusMap: DayStatusMap = {};

  for (const cell of cells) {
    const track = trackById[cell.trackId];
    if (!track) continue;

    const dates = getWeekDates(cell.weekId);
    const date = dates[cell.dayIndex];
    const dateKey = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;

    if (cell.status === "done") {
      if (!statusMap[dateKey]) statusMap[dateKey] = [];
      statusMap[dateKey].push({ track, status: cell.status });
    }

    if (cell.items?.length) {
      if (!taskMap[dateKey]) taskMap[dateKey] = [];
      for (const task of cell.items) {
        taskMap[dateKey].push({ task, cell, track });
      }
    }
  }
  return { dayTaskMap: taskMap, dayStatusMap: statusMap };
}

const NO_CELLS: Readonly<Record<string, Cell>> = {};

/** The tasks and done tracks of each day of a month, and the cells they come from (`cells`,
 *  by id, as the month shows them: what DayModal reads a day from).
 *
 *  One query per month shown (the cells of its weeks). Saves don't query it
 *  again: DayModal and the grid both save through gridStore, and the cells that
 *  change there are applied to the month in view, so a second edit in the same
 *  week shows up as well as the first.
 *
 *  A day may only be opened when `ready` (see MonthStatus). `retry` loads the month
 *  in view again after a failure. */
export function useCalendarCells(year: number, month: number) {
  const tracks = useTrackStore((s) => s.tracks);
  const tracksStatus = useTrackStore((s) => s.status);
  const hasTracks = tracks.length > 0;
  const [monthCells, setMonthCells] = useState<MonthCells | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<SettledLoad | null>(null);
  const monthKey = `${year}-${month}`;
  const status = getMonthStatus({ monthKey, attempt }, settled, { hasTracks, status: tracksStatus });
  // Changes made while the month's query is in flight: its result may predate them.
  const inFlightChanges = useRef<Cell[] | null>(null);

  useEffect(() => {
    if (!hasTracks) return;
    const weekIds = getWeekIdsForMonth(year, month);
    // A newer month (or a retry) supersedes this load: ignore its result.
    let cancelled = false;
    let errorToastId: string | null = null;
    inFlightChanges.current = [];

    getCellsForWeeks(weekIds)
      .then((rows) => {
        if (cancelled) return;
        const loaded: MonthCells = {
          weekIds: new Set(weekIds),
          cells: Object.fromEntries(rows.map((c) => [c.id, c])),
        };
        // The changes still being saved go last: opening their day without them, the next
        // save of its checklist would drop them.
        const changes = [...(inFlightChanges.current ?? []), ...getUnsavedCells(rows, loaded.weekIds)];
        setMonthCells(applyToMonth(loaded, changes));
        inFlightChanges.current = null;
        setSettled({ monthKey, attempt, failed: false });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(`[useCalendarCells] Failed to load month ${year}-${month + 1}:`, err);
        errorToastId = toast.error(MONTH_LOAD_ERROR);
        setSettled({ monthKey, attempt, failed: true });
      });
    return () => {
      cancelled = true;
      // The toast is about this load: it doesn't outlive a retry or a change of month.
      if (errorToastId) toast.dismiss(errorToastId);
    };
  }, [year, month, monthKey, attempt, hasTracks]);

  useEffect(
    () =>
      useGridStore.subscribe((state, prev) => {
        const changed = changedCells(prev.cells, state.cells);
        if (changed.length === 0) return;
        inFlightChanges.current?.push(...changed);
        setMonthCells((m) => (m ? applyToMonth(m, changed) : m));
      }),
    []
  );

  const todayKey = getTodayLocal().dateKey;
  const { cells, dayTaskMap, dayStatusMap } = useMemo(() => {
    if (!monthCells) return { cells: NO_CELLS, ...buildDayMaps([], tracks) };
    // The days to come show their tasks "en bucle", which aren't stored yet: a day is
    // with its first change, which DayModal makes to the list shown here (dayEdits.ts).
    const cells = projectCells(monthCells.cells, tracks, monthCells.weekIds, todayKey);
    return { cells, ...buildDayMaps(Object.values(cells), tracks) };
  }, [monthCells, tracks, todayKey]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { cells, dayTaskMap, dayStatusMap, ...status, retry };
}
