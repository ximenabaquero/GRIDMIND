"use client";
import type { Cell } from "@/app/lib/types";
import { useActiveSessionStore, sessionCellId } from "@/app/store/activeSessionStore";
import { useGridStore } from "@/app/store/gridStore";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";

/** Resolves once the grid has finished loading `weekId` (true), or false if it
 *  moved to another week in the meantime. */
function weekLoaded(weekId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = (s: { weekId: string; loading: boolean }): boolean => {
      if (s.weekId !== weekId) resolve(false);
      else if (!s.loading) resolve(true);
      else return false;
      return true;
    };
    if (settle(useGridStore.getState())) return;
    const unsubscribe = useGridStore.subscribe((s) => {
      if (settle(s)) unsubscribe();
    });
  });
}

/** Opens the activity modal of the active session's cell, where its time and
 *  draft are restored. The session can be on a week that isn't on screen
 *  (started last Sunday, or the user navigated away): saving goes through
 *  gridStore, which writes to the displayed week, so that week is brought on
 *  screen first.
 *  Returns false if there is nothing to open: no session, its track no longer
 *  exists (archived), or the grid moved to another week while loading. */
export async function openActiveSessionModal(): Promise<boolean> {
  const session = useActiveSessionStore.getState().session;
  if (!session) return false;
  const track = useTrackStore.getState().tracks.find((t) => t.id === session.trackId);
  if (!track) return false;

  if (useGridStore.getState().weekId !== session.weekId) {
    useGridStore.getState().goToWeek(session.weekId);
  }
  if (!(await weekLoaded(session.weekId))) return false;

  // It may have been saved or discarded meanwhile (e.g. from another tab).
  const id = sessionCellId(session);
  const current = useActiveSessionStore.getState().session;
  if (!current || sessionCellId(current) !== id) return false;

  const cell: Cell = useGridStore.getState().cells[id] ?? {
    id,
    trackId: session.trackId,
    weekId: session.weekId,
    dayIndex: session.dayIndex,
    status: "empty",
  };
  useUIStore.getState().openActivityModal(track, cell);
  return true;
}
