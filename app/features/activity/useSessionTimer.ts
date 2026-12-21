"use client";
import { useEffect, useState } from "react";
import {
  useActiveSessionStore,
  sessionElapsedMs,
  type CellRef,
  type SessionDraft,
} from "@/app/store/sessionStore";

/** How often the display refreshes while running. The elapsed value itself
 *  never depends on this interval: it is recomputed from timestamps. */
const TICK_MS = 500;

const readClock = () => Date.now();

/** Timer of the cell's active session, persisted in `sessionStore` (so it
 *  survives closing the modal and reloading the page). */
export function useSessionTimer(cell: CellRef) {
  const session = useActiveSessionStore((s) => s.sessions[cell.id]);
  const startSession = useActiveSessionStore((s) => s.startSession);
  const pauseSession = useActiveSessionStore((s) => s.pauseSession);
  const resumeSession = useActiveSessionStore((s) => s.resumeSession);
  const updateDraft = useActiveSessionStore((s) => s.updateDraft);
  const clearSession = useActiveSessionStore((s) => s.clearSession);

  // Clock reading used for the display only.
  const [now, setNow] = useState(readClock);
  const isRunning = !!session && session.runningSince !== null;

  useEffect(() => {
    if (!isRunning) return;
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, TICK_MS);
    // Browsers throttle or freeze timers in the background (iOS PWA, locked
    // screen): refresh at once when the page comes back.
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
      window.removeEventListener("focus", tick);
    };
  }, [isRunning]);

  const elapsedSeconds = session ? Math.floor(sessionElapsedMs(session, now) / 1000) : 0;

  return {
    session,
    isActive: !!session,
    isRunning,
    elapsedSeconds,
    start: () => startSession(cell),
    toggle: () => (isRunning ? pauseSession(cell.id) : resumeSession(cell.id)),
    updateDraft: (draft: SessionDraft) => updateDraft(cell.id, draft),
    clear: () => clearSession(cell.id),
    /** Pauses the session and returns what to save, measured at this instant
     *  (null if there is no session). */
    freeze: (): { startedAt: number; durationSeconds: number } | null => {
      pauseSession(cell.id);
      const frozen = useActiveSessionStore.getState().sessions[cell.id];
      if (!frozen) return null;
      return { startedAt: frozen.startedAt, durationSeconds: Math.floor(frozen.accumulatedMs / 1000) };
    },
  };
}
