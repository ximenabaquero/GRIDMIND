"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Cell, Reflection } from "@/app/lib/types";

/** The cell a session belongs to. */
export type SessionCellRef = Pick<Cell, "trackId" | "weekId" | "dayIndex">;

export type SessionFeeling = NonNullable<Reflection["feeling"]>;

/** The timed session in progress that hasn't been saved yet. There is at most
 *  one at a time, whatever the track or week.
 *  Elapsed time is never counted by an interval: it is derived from
 *  timestamps, so it stays right while the page sleeps (iOS background,
 *  locked screen) and across reloads. */
export interface ActiveSession {
  trackId: string;
  weekId: string;
  dayIndex: number;
  /** Start of the current run segment (ms), or null while paused. */
  startedAt: number | null;
  /** Time recorded by run segments that already ended, i.e. before the last pause (ms). */
  accumulatedMs: number;
  isPaused: boolean;
  /** Draft of the metric field, as typed. */
  metricValue: string;
  /** When the session was first started (ms). Saved as `Session.startedAt`. */
  firstStartedAt: number;
  /** Draft of the reflection fields typed while the session is open, kept so
   *  that closing the modal (or a failed save) doesn't lose them. */
  notes: string;
  feeling: SessionFeeling | null;
}

/** Elapsed time of a session at `now` (ms), pauses excluded. */
export function getSessionElapsedMs(session: ActiveSession, now: number): number {
  const current = session.isPaused || session.startedAt === null ? 0 : Math.max(0, now - session.startedAt);
  return session.accumulatedMs + current;
}

/** Whether the session belongs to the given cell. */
export function isSessionFor(session: ActiveSession | null, cell: SessionCellRef): session is ActiveSession {
  return (
    !!session &&
    session.trackId === cell.trackId &&
    session.weekId === cell.weekId &&
    session.dayIndex === cell.dayIndex
  );
}

/** Id of the cell the session belongs to (same format as gridStore's cell ids). */
export function sessionCellId(session: SessionCellRef): string {
  return `${session.trackId}_${session.weekId}_${session.dayIndex}`;
}

/** A session has time recorded once it is running or has elapsed time. */
export function hasRecordedTime(session: ActiveSession | null): boolean {
  return !!session && (!session.isPaused || session.accumulatedMs > 0);
}

/** The session and the user it belongs to. */
export interface SessionOwnership {
  session: ActiveSession | null;
  userId: string | null;
}

/** Where the session stands once `authUserId` is known to be signed in (null:
 *  signed out). Returns `current` itself when nothing changes.
 *  - Signed out: no session survives.
 *  - Another user's session is dropped.
 *  - A session without an owner (persisted by v1, before sessions were tied to
 *    a user) goes to the signed-in user if its track is one of theirs, and is
 *    dropped otherwise. `trackIds` null means their tracks aren't known yet
 *    (still loading, or the load failed): the session is kept, unowned, until
 *    they are. */
export function resolveSessionOwner(
  current: SessionOwnership,
  authUserId: string | null,
  trackIds: readonly string[] | null
): SessionOwnership {
  if (authUserId === null) {
    return current.session === null && current.userId === null ? current : { session: null, userId: null };
  }
  if (current.userId === authUserId) return current;
  if (current.session === null || current.userId !== null) return { session: null, userId: authUserId };
  if (trackIds === null) return current;
  return { session: trackIds.includes(current.session.trackId) ? current.session : null, userId: authUserId };
}

/** localStorage key of the persisted active session. */
export const ACTIVE_SESSION_STORAGE_KEY = "gridmind_active_session";

interface ActiveSessionState {
  session: ActiveSession | null;
  /** The signed-in user the store belongs to, i.e. the owner of `session`
   *  (set by `syncUser`). null when signed out, before the first sync, and
   *  while a session persisted without an owner (v1) waits to be claimed. */
  userId: string | null;
  /** Starts a running session for the cell. No-op while any session exists
   *  (another cell's session has to be discarded or saved first). */
  startSession: (cell: SessionCellRef, now?: number) => void;
  pauseSession: (now?: number) => void;
  resumeSession: (now?: number) => void;
  setMetricValue: (value: string) => void;
  setNotes: (value: string) => void;
  setFeeling: (value: SessionFeeling) => void;
  clearSession: () => void;
  /** Elapsed seconds of the session at `now` (0 if there is none). */
  getElapsedSeconds: (now?: number) => number;
  /** Ties the store to the signed-in user (null: signed out), see
   *  `resolveSessionOwner`. `trackIds`: that user's tracks, null while unknown. */
  syncUser: (userId: string | null, trackIds?: readonly string[] | null) => void;
}

type PersistedActiveSession = Pick<ActiveSessionState, "session" | "userId">;

const FEELINGS: readonly SessionFeeling[] = ["rough", "solid", "flow"];
const WEEK_ID = /^\d{4}-W\d{2}$/;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** Returns a well-formed session from whatever was found in localStorage, or null. */
function sanitizeSession(value: unknown): ActiveSession | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  if (
    typeof s.trackId !== "string" ||
    !s.trackId ||
    typeof s.weekId !== "string" ||
    !WEEK_ID.test(s.weekId) ||
    !Number.isInteger(s.dayIndex) ||
    (s.dayIndex as number) < 0 ||
    (s.dayIndex as number) > 6 ||
    !isTime(s.accumulatedMs) ||
    !isTime(s.firstStartedAt) ||
    !(s.startedAt === null || isTime(s.startedAt))
  ) {
    return null;
  }
  // Paused <=> no current run segment.
  const isPaused = s.isPaused === true || s.startedAt === null;
  return {
    trackId: s.trackId,
    weekId: s.weekId,
    dayIndex: s.dayIndex as number,
    startedAt: isPaused ? null : (s.startedAt as number),
    accumulatedMs: s.accumulatedMs,
    isPaused,
    metricValue: typeof s.metricValue === "string" ? s.metricValue : "",
    firstStartedAt: s.firstStartedAt,
    notes: typeof s.notes === "string" ? s.notes : "",
    feeling: FEELINGS.includes(s.feeling as SessionFeeling) ? (s.feeling as SessionFeeling) : null,
  };
}

/** Returns well-formed persisted state from whatever was found in localStorage. */
function sanitizePersisted(value: unknown): PersistedActiveSession {
  const p = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    session: sanitizeSession(p.session),
    userId: typeof p.userId === "string" && p.userId ? p.userId : null,
  };
}

export const useActiveSessionStore = create<ActiveSessionState>()(
  persist(
    (set, get) => {
      /** Applies `update` to the session, if there is one. */
      const updateSession = (update: (session: ActiveSession) => ActiveSession) =>
        set((s) => (s.session ? { session: update(s.session) } : s));

      return {
        session: null,
        userId: null,

        startSession: (cell, now = Date.now()) =>
          set((s) =>
            s.session
              ? s
              : {
                  session: {
                    trackId: cell.trackId,
                    weekId: cell.weekId,
                    dayIndex: cell.dayIndex,
                    startedAt: now,
                    accumulatedMs: 0,
                    isPaused: false,
                    metricValue: "",
                    firstStartedAt: now,
                    notes: "",
                    feeling: null,
                  },
                }
          ),

        pauseSession: (now = Date.now()) =>
          updateSession((session) =>
            session.isPaused
              ? session
              : { ...session, accumulatedMs: getSessionElapsedMs(session, now), startedAt: null, isPaused: true }
          ),

        resumeSession: (now = Date.now()) =>
          updateSession((session) =>
            session.isPaused ? { ...session, startedAt: now, isPaused: false } : session
          ),

        setMetricValue: (metricValue) => updateSession((session) => ({ ...session, metricValue })),
        setNotes: (notes) => updateSession((session) => ({ ...session, notes })),
        setFeeling: (feeling) => updateSession((session) => ({ ...session, feeling })),

        clearSession: () => set({ session: null }),

        getElapsedSeconds: (now = Date.now()) => {
          const { session } = get();
          return session ? Math.floor(getSessionElapsedMs(session, now) / 1000) : 0;
        },

        syncUser: (userId, trackIds = null) => {
          const { session, userId: owner } = get();
          const next = resolveSessionOwner({ session, userId: owner }, userId, trackIds);
          if (next.session === session && next.userId === owner) return;
          set(next);
        },
      };
    },
    {
      name: ACTIVE_SESSION_STORAGE_KEY,
      // v2: the user the session belongs to (`userId`).
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (s): PersistedActiveSession => ({ session: s.session, userId: s.userId }),
      // v1 stored the session alone: it has no owner, which `syncUser`
      // resolves once the signed-in user and their tracks are known.
      migrate: (persisted, version) => {
        const state = sanitizePersisted(persisted);
        return version < 2 ? { ...state, userId: null } : state;
      },
      merge: (persisted, current) => ({ ...current, ...sanitizePersisted(persisted) }),
    }
  )
);

// Other tabs share the session: follow their changes, so a stale tab can't
// start a second session or bring back one that was saved or discarded.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    // key null: the whole storage was cleared.
    if (e.key === ACTIVE_SESSION_STORAGE_KEY || e.key === null) void useActiveSessionStore.persist.rehydrate();
  });
}
