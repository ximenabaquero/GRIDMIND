"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import type { Cell, Track } from "@/app/lib/types";
import { getDoneCellsSince } from "@/app/db/queries/cells";
import {
  applyCellsToDoneIndex,
  computeStreaks,
  indexDoneCells,
  streakWindowStart,
  type DoneCellIndex,
} from "@/app/lib/streaks";
import { changedCells } from "@/app/lib/cellOverlay";
import { getTodayLocal } from "@/app/lib/today";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";

const STREAKS_ERROR = "No se pudieron calcular tus rachas.";

/** Streak per track id.
 *
 *  Reads the history once per set of tracks: ONE query for the done cells of
 *  all of them in the streak window (three columns). After that it never
 *  queries again on a cell change: every load and save of a cell goes through
 *  gridStore.cells, and the cells that change there are applied to that history
 *  locally, so the streak follows each change at once (the same rules,
 *  computeStreak, run on the result). */
export function useStreaks(tracks: Track[]): Record<string, number> {
  // Sorted: reordering the tracks doesn't change what to read.
  const trackKey = tracks.map((t) => t.id).sort().join(",");
  const [history, setHistory] = useState<DoneCellIndex | null>(null);
  // Bumped to read again after a failure (see the subscription below).
  const [attempt, setAttempt] = useState(0);
  const failedRef = useRef(false);
  // Changes made while the query is in flight: its result may predate them.
  const inFlightChanges = useRef<Cell[] | null>(null);

  useEffect(() => {
    if (!trackKey) return;
    // A newer run (another set of tracks) supersedes this one: ignore its result.
    let cancelled = false;
    failedRef.current = false;
    inFlightChanges.current = [];
    getDoneCellsSince(trackKey.split(","), streakWindowStart(getTodayLocal().weekId))
      .then((rows) => {
        if (cancelled) return;
        setHistory(applyCellsToDoneIndex(indexDoneCells(rows), inFlightChanges.current ?? []));
        inFlightChanges.current = null;
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("[useStreaks] Failed to compute streaks:", err);
        failedRef.current = true;
        toast.error(STREAKS_ERROR);
      });
    return () => {
      cancelled = true;
    };
  }, [trackKey, attempt]);

  useEffect(
    () =>
      useGridStore.subscribe((state, prev) => {
        const changed = changedCells(prev.cells, state.cells);
        if (changed.length === 0) return;
        inFlightChanges.current?.push(...changed);
        setHistory((index) => (index ? applyCellsToDoneIndex(index, changed) : index));
        // After a failed read, the next change tries again instead of never.
        if (failedRef.current) {
          failedRef.current = false;
          setAttempt((n) => n + 1);
        }
      }),
    []
  );

  const currentWeekId = getTodayLocal().weekId;
  return useMemo(
    () => (history ? computeStreaks(history, tracks, currentWeekId) : {}),
    [history, tracks, currentWeekId]
  );
}
