"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Cell } from "@/app/lib/types";
import { getCellsForWeeks } from "@/app/db/queries/cells";
import { changedCells, overlayCells } from "@/app/lib/cellOverlay";
import { getTodayLocal } from "@/app/lib/today";
import { getUnsavedCells, useGridStore } from "@/app/store/gridStore";
import { panelWeekIds } from "./panelTasks";

/** The cells of the weeks the panel works with, by id. */
export interface PanelCells {
  /** The day they were read for: another day needs other weeks. */
  todayKey: string;
  weekIds: ReadonlySet<string>;
  cells: Readonly<Record<string, Cell>>;
}

/** The last read that finished, well or badly. */
interface SettledLoad {
  todayKey: string;
  /** Which attempt it was: a retry asks for the same weeks again. */
  attempt: number;
  failed: boolean;
}

export interface PanelStatus {
  loading: boolean;
  /** The read failed. Stays true while a retry is in flight. */
  failed: boolean;
}

/** What the panel knows about its weeks, from the last read that finished. */
export function getPanelStatus(view: { todayKey: string; attempt: number }, settled: SettledLoad | null): PanelStatus {
  const ofToday = settled !== null && settled.todayKey === view.todayKey ? settled : null;
  return {
    loading: ofToday === null || ofToday.attempt !== view.attempt,
    failed: ofToday !== null && ofToday.failed,
  };
}

/** Applies changed cells to the panel's: only the cells of its weeks belong to it. */
export function applyToPanel(panel: PanelCells, changed: Iterable<Cell>): PanelCells {
  const cells = overlayCells(panel.cells, changed, (cell) => (panel.weekIds.has(cell.weekId) ? cell : null));
  return cells === panel.cells ? panel : { ...panel, cells };
}

/** The cells of the weeks around today (see panelWeekIds), whatever week the grid shows.
 *
 *  One query per week, once per day (and per retry). After that it never reads again:
 *  every load and save of a cell goes through gridStore.cells, and the cells that change
 *  there are applied to this copy, so what is done in the grid shows here at once (and
 *  what the panel saves shows in the grid, as it saves through that store). The changes
 *  still on their way when the weeks are read are laid over the rows.
 *
 *  `cells` is null until the read ends well: nothing may be saved from an unknown day
 *  (a checklist is stored whole). */
export function usePanelCells() {
  const todayKey = getTodayLocal().dateKey;
  const [panel, setPanel] = useState<PanelCells | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<SettledLoad | null>(null);
  // Changes made while the read is in flight: its rows may predate them.
  const inFlightChanges = useRef<Cell[] | null>(null);

  useEffect(() => {
    const weekIds = panelWeekIds(todayKey);
    // A newer read (another day, or a retry) supersedes this one: ignore its result.
    let cancelled = false;
    inFlightChanges.current = [];

    // One query per week: a single one for all of them could go over Supabase's maximum
    // of rows, and a cell cut from its result would look empty.
    Promise.all(weekIds.map((weekId) => getCellsForWeeks([weekId])))
      .then((weeks) => {
        if (cancelled) return;
        const rows = weeks.flat();
        const read: PanelCells = {
          todayKey,
          weekIds: new Set(weekIds),
          cells: Object.fromEntries(rows.map((cell) => [cell.id, cell])),
        };
        // The changes still being saved go last: they are newer than anything read.
        const changes = [...(inFlightChanges.current ?? []), ...getUnsavedCells(rows, read.weekIds)];
        setPanel(applyToPanel(read, changes));
        inFlightChanges.current = null;
        setSettled({ todayKey, attempt, failed: false });
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("[usePanelCells] Failed to read the weeks of the panel:", err);
        setSettled({ todayKey, attempt, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [todayKey, attempt]);

  useEffect(
    () =>
      useGridStore.subscribe((state, prev) => {
        const changed = changedCells(prev.cells, state.cells);
        if (changed.length === 0) return;
        inFlightChanges.current?.push(...changed);
        setPanel((current) => (current ? applyToPanel(current, changed) : current));
      }),
    []
  );

  const status = getPanelStatus({ todayKey, attempt }, settled);
  const known = !status.loading && !status.failed && panel?.todayKey === todayKey;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...status, cells: known ? panel.cells : null, todayKey, retry };
}
