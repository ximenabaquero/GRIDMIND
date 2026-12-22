"use client";
import type { Cell } from "@/app/lib/types";
import { useActiveSessionStore, sessionCellId } from "@/app/store/activeSessionStore";
import { useGridStore } from "@/app/store/gridStore";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";

type WeekOutcome = "loaded" | "failed" | "left";

/** Resolves once the grid has finished loading `weekId`: "loaded" with its
 *  cells, "failed" without them (they are unknown, not empty), or "left" if it
 *  moved to another week in the meantime. */
function weekSettled(weekId: string): Promise<WeekOutcome> {
  return new Promise((resolve) => {
    const settle = (s: { weekId: string; loading: boolean; loadError: string | null }): boolean => {
      if (s.weekId !== weekId) resolve("left");
      else if (s.loading) return false;
      else resolve(s.loadError ? "failed" : "loaded");
      return true;
    };
    if (settle(useGridStore.getState())) return;
    const unsubscribe = useGridStore.subscribe((s) => {
      if (settle(s)) unsubscribe();
    });
  });
}

/** Closes the activity modal the user came from when the session couldn't be
 *  opened and that modal is no longer safe: its cell belongs to another week
 *  than the one on screen, which is where gridStore would save it. It also
 *  closes when the week on screen failed to load, so that the grid's error
 *  notice with "Reintentar" isn't left behind the modal. Nothing is lost: the
 *  active session (time and drafts) lives in its own store. */
function closeStrandedModal(): void {
  const { modal, closeModal } = useUIStore.getState();
  const { weekId, loadError } = useGridStore.getState();
  if (modal?.kind === "activity" && (modal.cell.weekId !== weekId || loadError)) closeModal();
}

/** Opens the activity modal of the active session's cell, where its time and
 *  draft are restored. The session can be on a week that isn't on screen
 *  (started last Sunday, or the user navigated away): saving goes through
 *  gridStore, which writes to the displayed week, so that week is brought on
 *  screen first.
 *  Returns false if it didn't open: no session, its track no longer exists
 *  (archived), the grid moved to another week while loading, or the week failed
 *  to load. In that last case the grid stays on that week, showing its error
 *  notice, and no cell is opened: it would look empty when it is unknown. */
export async function openActiveSessionModal(): Promise<boolean> {
  const session = useActiveSessionStore.getState().session;
  if (!session) return false;
  const track = useTrackStore.getState().tracks.find((t) => t.id === session.trackId);
  if (!track) return false;

  const grid = useGridStore.getState();
  // Already on screen but failed to load: ask for it again.
  const needsRetry = grid.loadError !== null && !grid.loading;
  if (grid.weekId !== session.weekId || needsRetry) grid.goToWeek(session.weekId);
  const outcome = await weekSettled(session.weekId);

  // It may have been saved or discarded meanwhile (e.g. from another tab).
  const id = sessionCellId(session);
  const current = useActiveSessionStore.getState().session;
  if (outcome !== "loaded" || !current || sessionCellId(current) !== id) {
    closeStrandedModal();
    return false;
  }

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
