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

/** Longest a session runs without a pause (4 h). A run segment that reaches it
 *  (a session forgotten for hours or days, a phone left in a drawer) is paused
 *  right at that point, so it records 4 h, not the days it was left running. */
export const MAX_SESSION_MS = 4 * 60 * 60 * 1000;

/** What the UI can tell the user when `wasAutoPaused` is set. */
export const SESSION_AUTO_PAUSED_MESSAGE = `Tu sesión se pausó automáticamente tras ${MAX_SESSION_MS / (60 * 60 * 1000)} h seguidas.`;

/** Elapsed time of a session at `now` (ms), pauses excluded. The current run
 *  segment counts up to MAX_SESSION_MS at most (see `hasReachedSessionLimit`). */
export function getSessionElapsedMs(session: ActiveSession, now: number): number {
  const current =
    session.isPaused || session.startedAt === null
      ? 0
      : Math.min(MAX_SESSION_MS, Math.max(0, now - session.startedAt));
  return session.accumulatedMs + current;
}

/** Whether the session has been running for MAX_SESSION_MS without a pause,
 *  i.e. it has to be paused at that limit. */
export function hasReachedSessionLimit(session: ActiveSession, now: number): boolean {
  return !session.isPaused && session.startedAt !== null && now - session.startedAt >= MAX_SESSION_MS;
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
  /** The session was paused automatically after running MAX_SESSION_MS
   *  without a pause. Cleared by `acknowledgeAutoPause`, by resuming, and when
   *  the session ends. */
  wasAutoPaused: boolean;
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
  /** Pauses the session at MAX_SESSION_MS if its run segment reached it, and
   *  sets `wasAutoPaused`. Returns whether it paused it. */
  enforceSessionLimit: (now?: number) => boolean;
  /** Clears `wasAutoPaused` (the UI has shown its notice). */
  acknowledgeAutoPause: () => void;
}

type PersistedActiveSession = Pick<ActiveSessionState, "session" | "userId" | "wasAutoPaused">;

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
  const session = sanitizeSession(p.session);
  return {
    session,
    userId: typeof p.userId === "string" && p.userId ? p.userId : null,
    wasAutoPaused: !!session && session.isPaused && p.wasAutoPaused === true,
  };
}

/** The session paused at `now` (or at the limit, if its run segment reached it). */
const pausedAt = (session: ActiveSession, now: number): ActiveSession => ({
  ...session,
  accumulatedMs: getSessionElapsedMs(session, now),
  startedAt: null,
  isPaused: true,
});

export const useActiveSessionStore = create<ActiveSessionState>()(
  persist(
    (set, get) => {
      /** Applies `update` to the session, if there is one. */
      const updateSession = (update: (session: ActiveSession) => ActiveSession) =>
        set((s) => (s.session ? { session: update(s.session) } : s));

      return {
        session: null,
        userId: null,
        wasAutoPaused: false,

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
                  wasAutoPaused: false,
                }
          ),

        // Pausing past the limit (e.g. saving a session forgotten overnight)
        // records MAX_SESSION_MS, like the automatic pause, and says so.
        pauseSession: (now = Date.now()) =>
          set((s) =>
            !s.session || s.session.isPaused
              ? s
              : {
                  session: pausedAt(s.session, now),
                  wasAutoPaused: hasReachedSessionLimit(s.session, now),
                }
          ),

        resumeSession: (now = Date.now()) =>
          set((s) =>
            s.session?.isPaused
              ? { session: { ...s.session, startedAt: now, isPaused: false }, wasAutoPaused: false }
              : s
          ),

        setMetricValue: (metricValue) => updateSession((session) => ({ ...session, metricValue })),
        setNotes: (notes) => updateSession((session) => ({ ...session, notes })),
        setFeeling: (feeling) => updateSession((session) => ({ ...session, feeling })),

        clearSession: () => set({ session: null, wasAutoPaused: false }),

        getElapsedSeconds: (now = Date.now()) => {
          const { session } = get();
          return session ? Math.floor(getSessionElapsedMs(session, now) / 1000) : 0;
        },

        syncUser: (userId, trackIds = null) => {
          const { session, userId: owner, wasAutoPaused } = get();
          const next = resolveSessionOwner({ session, userId: owner }, userId, trackIds);
          if (next.session === session && next.userId === owner) return;
          set({ ...next, wasAutoPaused: next.session ? wasAutoPaused : false });
        },

        enforceSessionLimit: (now = Date.now()) => {
          const { session } = get();
          if (!session || !hasReachedSessionLimit(session, now)) return false;
          set({ session: pausedAt(session, now), wasAutoPaused: true });
          return true;
        },

        acknowledgeAutoPause: () => {
          if (get().wasAutoPaused) set({ wasAutoPaused: false });
        },
      };
    },
    {
      name: ACTIVE_SESSION_STORAGE_KEY,
      // v2: the user the session belongs to (`userId`) and `wasAutoPaused`.
      version: 2,
      storage: createJSONStorage(() => localStorage),
      partialize: (s): PersistedActiveSession => ({
        session: s.session,
        userId: s.userId,
        wasAutoPaused: s.wasAutoPaused,
      }),
      // v1 stored the session alone: it has no owner, which `syncUser`
      // resolves once the signed-in user and their tracks are known.
      migrate: (persisted, version) => {
        const state = sanitizePersisted(persisted);
        return version < 2 ? { ...state, userId: null, wasAutoPaused: false } : state;
      },
      merge: (persisted, current) => ({ ...current, ...sanitizePersisted(persisted) }),
      // On every rehydration (page load, another tab's change): a session left
      // running past the limit is paused there, and that is written back.
      // `state` is the store's state; the store itself may not exist yet.
      onRehydrateStorage: () => (state) => {
        state?.enforceSessionLimit();
      },
    }
  )
);

if (typeof window !== "undefined") {
  // Other tabs share the session: follow their changes, so a stale tab can't
  // start a second session or bring back one that was saved or discarded.
  window.addEventListener("storage", (e) => {
    // key null: the whole storage was cleared.
    if (e.key === ACTIVE_SESSION_STORAGE_KEY || e.key === null) void useActiveSessionStore.persist.rehydrate();
  });

  // A session left running past the limit while the page is open (modal
  // closed or not) is paused at the limit: by a timer set for that moment,
  // and, since browsers throttle or freeze timers in the background (iOS PWA,
  // locked screen), as soon as the page comes back.
  const enforceLimit = () => useActiveSessionStore.getState().enforceSessionLimit();
  const runStartOf = (session: ActiveSession | null) => (session && !session.isPaused ? session.startedAt : null);
  let limitTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleLimit = (runStart: number | null) => {
    clearTimeout(limitTimer);
    if (runStart === null) return;
    limitTimer = setTimeout(() => {
      if (!enforceLimit()) scheduleLimit(runStartOf(useActiveSessionStore.getState().session));
    }, Math.max(0, runStart + MAX_SESSION_MS - Date.now()));
  };

  scheduleLimit(runStartOf(useActiveSessionStore.getState().session));
  useActiveSessionStore.subscribe((s, prev) => {
    const runStart = runStartOf(s.session);
    if (runStart !== runStartOf(prev.session)) scheduleLimit(runStart);
  });
  const onVisible = () => {
    if (document.visibilityState === "visible") enforceLimit();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("pageshow", onVisible);
  window.addEventListener("focus", onVisible);
}
