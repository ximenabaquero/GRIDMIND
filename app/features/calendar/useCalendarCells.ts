"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import type { Cell, Track, Task, CellStatus } from "@/app/lib/types";
import { getWeekIdUTC, getWeekDates } from "@/app/lib/types";
import { getCellsForWeeks } from "@/app/db/queries/cells";
import { changedCells, overlayCells } from "@/app/lib/cellOverlay";
import { useTrackStore } from "@/app/store/trackStore";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";

const MONTH_LOAD_ERROR = "No se pudo cargar el calendario de este mes. Revisa tu conexión.";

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

/** The tasks and done tracks of each day of a month.
 *
 *  One query per month shown (the cells of its weeks). Saves don't query it
 *  again: DayModal and the grid both save through gridStore, and the cells that
 *  change there are applied to the month in view, so a second edit in the same
 *  week shows up as well as the first. */
export function useCalendarCells(year: number, month: number) {
  const tracks = useTrackStore((s) => s.tracks);
  const hasTracks = tracks.length > 0;
  const [monthCells, setMonthCells] = useState<MonthCells | null>(null);
  // "year-month" of the last fetch that settled; the month in view is loading until its own fetch settles
  const [settledMonthKey, setSettledMonthKey] = useState<string | null>(null);
  const loading = hasTracks && settledMonthKey !== `${year}-${month}`;
  // Changes made while the month's query is in flight: its result may predate them.
  const inFlightChanges = useRef<Cell[] | null>(null);

  useEffect(() => {
    if (!hasTracks) return;
    const monthKey = `${year}-${month}`;
    const weekIds = getWeekIdsForMonth(year, month);
    // A newer month supersedes this one: ignore its result.
    let cancelled = false;
    inFlightChanges.current = [];

    getCellsForWeeks(weekIds)
      .then((rows) => {
        if (cancelled) return;
        const loaded: MonthCells = {
          weekIds: new Set(weekIds),
          cells: Object.fromEntries(rows.map((c) => [c.id, c])),
        };
        setMonthCells(applyToMonth(loaded, inFlightChanges.current ?? []));
        inFlightChanges.current = null;
        setSettledMonthKey(monthKey);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(`[useCalendarCells] Failed to load month ${year}-${month + 1}:`, err);
        toast.error(MONTH_LOAD_ERROR);
        setSettledMonthKey(monthKey);
      });
    return () => {
      cancelled = true;
    };
  }, [year, month, hasTracks]);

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

  const { dayTaskMap, dayStatusMap } = useMemo(
    () => buildDayMaps(monthCells ? Object.values(monthCells.cells) : [], tracks),
    [monthCells, tracks]
  );

  return { dayTaskMap, dayStatusMap, loading };
}
