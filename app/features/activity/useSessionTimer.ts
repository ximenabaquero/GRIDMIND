"use client";
import { useEffect, useState } from "react";
import {
  useActiveSessionStore,
  getSessionElapsedMs,
  isSessionFor,
  type ActiveSession,
  type SessionCellRef,
  type SessionFeeling,
} from "@/app/store/activeSessionStore";

const readClock = () => Date.now();

const elapsedSecondsAt = (session: ActiveSession | null, now: number) =>
  session ? Math.floor(getSessionElapsedMs(session, now) / 1000) : 0;

/** Timer of the open cell's session, persisted in `activeSessionStore` (so it
 *  survives closing the modal and reloading the page).
 *  There is a single session at a time: when it belongs to another cell it is
 *  returned as `otherSession`, and this cell can't start one until it is
 *  saved or discarded.
 *  A session that runs MAX_SESSION_MS without a pause is paused there (on each
 *  refresh, and when the page comes back), and `wasAutoPaused` tells the UI. */
export function useSessionTimer(cell: SessionCellRef) {
  const active = useActiveSessionStore((s) => s.session);
  const startSession = useActiveSessionStore((s) => s.startSession);
  const pauseSession = useActiveSessionStore((s) => s.pauseSession);
  const resumeSession = useActiveSessionStore((s) => s.resumeSession);
  const setMetricValue = useActiveSessionStore((s) => s.setMetricValue);
  const setNotes = useActiveSessionStore((s) => s.setNotes);
  const setFeeling = useActiveSessionStore((s) => s.setFeeling);
  const clearSession = useActiveSessionStore((s) => s.clearSession);
  const autoPaused = useActiveSessionStore((s) => s.wasAutoPaused);
  const acknowledgeAutoPause = useActiveSessionStore((s) => s.acknowledgeAutoPause);

  const session = isSessionFor(active, cell) ? active : null;
  const otherSession = active && !session ? active : null;

  // Clock reading used for the display only: the elapsed value itself is
  // always derived from the session's timestamps.
  const [now, setNow] = useState(readClock);
  const runStart = active && !active.isPaused ? active.startedAt : null;
  const runBase = active?.accumulatedMs ?? 0;

  useEffect(() => {
    if (runStart === null) return;
    // Pauses the session at the limit if it reached it (this effect then ends
    // with the run). Returns whether it did.
    const enforceLimit = (now: number) => useActiveSessionStore.getState().enforceSessionLimit(now);
    // A session forgotten past the limit is paused there right away.
    if (enforceLimit(Date.now())) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    // Refresh once per elapsed second, aligned to the second boundary so the
    // display never skips a second.
    const schedule = () => {
      const elapsed = runBase + Math.max(0, Date.now() - runStart);
      timeout = setTimeout(tick, 1000 - (elapsed % 1000) + 10);
    };
    const tick = () => {
      clearTimeout(timeout);
      const now = Date.now();
      setNow(now);
      if (!enforceLimit(now)) schedule();
    };
    // Browsers throttle or freeze timers in the background (iOS PWA, locked
    // screen): refresh at once when the page comes back.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [runStart, runBase]);

  /** Runs `action` only if the stored session is this cell's (the store may
   *  have changed since this render, e.g. from another tab). */
  const ifOwn = (action: () => void): boolean => {
    if (!isSessionFor(useActiveSessionStore.getState().session, cell)) return false;
    action();
    return true;
  };

  return {
    /** This cell's session (null if there is none, or it belongs to another cell). */
    session,
    isActive: !!session,
    isRunning: !!session && !session.isPaused,
    elapsedSeconds: elapsedSecondsAt(session, now),
    /** This cell's session was paused automatically after running
     *  MAX_SESSION_MS without a pause: the UI should say so (see
     *  SESSION_AUTO_PAUSED_MESSAGE). Cleared by `acknowledgeAutoPause`, by
     *  resuming, and when the session is saved or discarded. */
    wasAutoPaused: !!session && autoPaused,
    /** The session of another cell, which blocks starting one here. */
    otherSession,
    otherElapsedSeconds: elapsedSecondsAt(otherSession, now),

    /** Starts this cell's session (no-op while any session exists). Returns
     *  whether this cell has the session afterwards. */
    start: (): boolean => {
      startSession(cell);
      return isSessionFor(useActiveSessionStore.getState().session, cell);
    },
    pause: () => ifOwn(pauseSession),
    resume: () => ifOwn(resumeSession),
    toggle: () => {
      const current = useActiveSessionStore.getState().session;
      if (!isSessionFor(current, cell)) return;
      if (current.isPaused) resumeSession();
      else pauseSession();
    },
    /** The auto-pause notice was shown: clears `wasAutoPaused`. */
    acknowledgeAutoPause: () => ifOwn(acknowledgeAutoPause),
    /** Drops this cell's session. */
    reset: () => ifOwn(clearSession),
    /** Drops the other cell's session, so that this cell can start one. */
    discardOther: () => {
      const current = useActiveSessionStore.getState().session;
      if (current && !isSessionFor(current, cell)) clearSession();
    },
    setMetricValue: (value: string) => ifOwn(() => setMetricValue(value)),
    setNotes: (value: string) => ifOwn(() => setNotes(value)),
    setFeeling: (value: SessionFeeling) => ifOwn(() => setFeeling(value)),
    /** Pauses the session and returns what to save, measured at this instant
     *  (null if this cell has no session). */
    freeze: (): { startedAt: number; durationSeconds: number } | null => {
      if (!ifOwn(pauseSession)) return null;
      const frozen = useActiveSessionStore.getState().session;
      if (!isSessionFor(frozen, cell)) return null;
      return { startedAt: frozen.firstStartedAt, durationSeconds: Math.floor(frozen.accumulatedMs / 1000) };
    },
  };
}
