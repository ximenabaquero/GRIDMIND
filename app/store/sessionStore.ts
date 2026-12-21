"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Cell, Reflection } from "@/app/lib/types";

export type CellRef = Pick<Cell, "id" | "trackId" | "weekId" | "dayIndex">;

/** Reflection fields typed while the session is still open, kept so that
 *  closing the modal (or a failed save) doesn't lose them. */
export interface SessionDraft {
  metric?: string;
  notes?: string;
  feeling?: NonNullable<Reflection["feeling"]>;
}

/** A timed session that hasn't been saved yet, one per cell.
 *  Elapsed time is never counted by an interval: it is derived from
 *  timestamps, so it stays right while the page sleeps (iOS background,
 *  locked screen) and across reloads. */
export interface ActiveSession {
  cellId: string;
  trackId: string;
  weekId: string;
  dayIndex: number;
  /** When the session was first started (ms). Saved as `Session.startedAt`. */
  startedAt: number;
  /** Time recorded by run segments that already ended, i.e. before the last pause (ms). */
  accumulatedMs: number;
  /** Start of the current run segment (ms), or null while paused. */
  runningSince: number | null;
  draft?: SessionDraft;
}

/** Elapsed time of a session at `now` (ms), pauses excluded. */
export function sessionElapsedMs(session: ActiveSession, now: number): number {
  const current = session.runningSince === null ? 0 : Math.max(0, now - session.runningSince);
  return session.accumulatedMs + current;
}

/** A session has time recorded once it is running or has elapsed time. */
export function hasRecordedTime(session: ActiveSession | undefined): boolean {
  return !!session && (session.runningSince !== null || session.accumulatedMs > 0);
}

/** localStorage key of the persisted active sessions. */
export const ACTIVE_SESSIONS_STORAGE_KEY = "gridmind_active_sessions";

interface ActiveSessionState {
  sessions: Record<string, ActiveSession>; // keyed by cell id
  /** Starts a running session for the cell (no-op if it already has one). */
  startSession: (cell: CellRef, now?: number) => void;
  pauseSession: (cellId: string, now?: number) => void;
  resumeSession: (cellId: string, now?: number) => void;
  updateDraft: (cellId: string, draft: SessionDraft) => void;
  clearSession: (cellId: string) => void;
}

function isActiveSession(value: unknown): value is ActiveSession {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.cellId === "string" &&
    typeof s.trackId === "string" &&
    typeof s.weekId === "string" &&
    typeof s.dayIndex === "number" &&
    typeof s.startedAt === "number" &&
    typeof s.accumulatedMs === "number" &&
    (s.runningSince === null || typeof s.runningSince === "number")
  );
}

/** Keeps only well-formed entries of whatever was found in localStorage. */
function sanitizeSessions(value: unknown): Record<string, ActiveSession> {
  const sessions: Record<string, ActiveSession> = {};
  if (!value || typeof value !== "object") return sessions;
  for (const [id, session] of Object.entries(value)) {
    if (isActiveSession(session) && session.cellId === id) sessions[id] = session;
  }
  return sessions;
}

export const useActiveSessionStore = create<ActiveSessionState>()(
  persist(
    (set) => ({
      sessions: {},

      startSession: (cell, now = Date.now()) =>
        set((s) =>
          s.sessions[cell.id]
            ? s
            : {
                sessions: {
                  ...s.sessions,
                  [cell.id]: {
                    cellId: cell.id,
                    trackId: cell.trackId,
                    weekId: cell.weekId,
                    dayIndex: cell.dayIndex,
                    startedAt: now,
                    accumulatedMs: 0,
                    runningSince: now,
                  },
                },
              }
        ),

      pauseSession: (cellId, now = Date.now()) =>
        set((s) => {
          const session = s.sessions[cellId];
          if (!session || session.runningSince === null) return s;
          return {
            sessions: {
              ...s.sessions,
              [cellId]: { ...session, accumulatedMs: sessionElapsedMs(session, now), runningSince: null },
            },
          };
        }),

      resumeSession: (cellId, now = Date.now()) =>
        set((s) => {
          const session = s.sessions[cellId];
          if (!session || session.runningSince !== null) return s;
          return { sessions: { ...s.sessions, [cellId]: { ...session, runningSince: now } } };
        }),

      updateDraft: (cellId, draft) =>
        set((s) => {
          const session = s.sessions[cellId];
          if (!session) return s;
          return {
            sessions: { ...s.sessions, [cellId]: { ...session, draft: { ...session.draft, ...draft } } },
          };
        }),

      clearSession: (cellId) =>
        set((s) => {
          if (!s.sessions[cellId]) return s;
          const sessions = { ...s.sessions };
          delete sessions[cellId];
          return { sessions };
        }),
    }),
    {
      name: ACTIVE_SESSIONS_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ sessions: s.sessions }),
      merge: (persisted, current) => ({
        ...current,
        sessions: sanitizeSessions((persisted as { sessions?: unknown } | undefined)?.sessions),
      }),
    }
  )
);
