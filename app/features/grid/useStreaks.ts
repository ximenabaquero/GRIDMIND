"use client";
import { useState, useEffect } from "react";
import type { Track } from "@/app/lib/types";
import { getWeekId } from "@/app/lib/types";
import { getCellsForTrack } from "@/app/db/queries/cells";
import { computeStreak } from "@/app/lib/streaks";
import { useGridStore } from "@/app/store/gridStore";
import { toast } from "@/app/store/toastStore";

const STREAKS_ERROR = "No se pudieron calcular tus rachas.";

export function useStreaks(tracks: Track[]): Record<string, number> {
  const [streaks, setStreaks] = useState<Record<string, number>>({});
  const changedWeekId = useGridStore((s) => s.changedWeekId);
  const trackKey = tracks.map((t) => t.id).join(",");

  useEffect(() => {
    if (tracks.length === 0) return;
    const currentWeekId = getWeekId(new Date());
    // A newer run (tracks or a cell changed) supersedes this one: ignore its result.
    let cancelled = false;

    Promise.all(
      tracks.map(async (track) => {
        const cells = await getCellsForTrack(track.id);
        return {
          id: track.id,
          streak: computeStreak(cells, track.weeklyTarget, currentWeekId),
        };
      })
    )
      .then((results) => {
        if (cancelled) return;
        const map: Record<string, number> = {};
        for (const r of results) map[r.id] = r.streak;
        setStreaks(map);
      })
      .catch((err) => {
        // One request per track: Promise.all rejects once, so this is one toast at most.
        console.error("[useStreaks] Failed to compute streaks:", err);
        if (!cancelled) toast.error(STREAKS_ERROR);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey, changedWeekId]);

  return streaks;
}
