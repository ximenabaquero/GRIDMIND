"use client";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { Track } from "@/app/lib/types";
import { getWeekDates } from "@/app/lib/types";
import type { ActiveSession } from "@/app/store/activeSessionStore";
import { useTrackStore } from "@/app/store/trackStore";
import { useUIStore } from "@/app/store/uiStore";
import { formatTime, type SessionTimer } from "./activityLogic";
import { openActiveSessionModal } from "./openActiveSession";
import { TrackIcon } from "@/app/components/pixel/TrackIcon";

const WEEKDAYS_ES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

/** "lunes 14": weekday and day of the month of a session's cell. */
function formatSessionDay(session: Pick<ActiveSession, "weekId" | "dayIndex">): string {
  // getWeekDates gives UTC-midnight dates: read them with UTC methods.
  const date = getWeekDates(session.weekId)[session.dayIndex];
  return `${WEEKDAYS_ES[session.dayIndex]} ${date.getUTCDate()}`;
}

interface ActiveSessionNoticeProps {
  session: ActiveSession;
  /** The session's track, or undefined if it no longer exists (archived). */
  track: Track | undefined;
  /** Recorded time, already formatted (e.g. "05:02"). */
  elapsedLabel: string;
  /** "Ir a esa sesión" is opening the other cell (its week may be loading). */
  opening: boolean;
  onGoToSession: () => void;
  onDiscard: () => void;
}

/** Shown instead of Start when another cell already has the session in
 *  progress: there is only one at a time. */
export function ActiveSessionNotice({
  session,
  track,
  elapsedLabel,
  opening,
  onGoToSession,
  onDiscard,
}: ActiveSessionNoticeProps) {
  const id = useId();
  const where = `${formatSessionDay(session)} (${elapsedLabel})`;
  return (
    <div
      role="group"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      data-active-session-notice
      className="pixel-box pixel-box-panel pixel-box-lavender flex flex-col gap-3 p-3"
    >
      <div className="flex flex-col gap-1">
        <p id={`${id}-title`} className="text-sm font-bold text-text-primary break-words">
          {session.isPaused ? "Ya tienes una sesión en pausa" : "Ya tienes una sesión en curso"}:{" "}
          {track ? (
            <>
              <TrackIcon emoji={track.icon} size={16} /> {track.name} · {where}
            </>
          ) : (
            where
          )}
        </p>
        <p id={`${id}-desc`} className="text-xs text-text-secondary">
          {track
            ? "Solo puede haber una sesión a la vez. Termínala o descártala para empezar aquí."
            : "Su actividad ya no existe (se archivó), así que solo puedes descartarla para empezar aquí."}
        </p>
      </div>
      {/* Stacked on a phone (main action on top), one row from `sm`. */}
      <div className="flex flex-col gap-3 pr-1 pb-1 sm:flex-row">
        {track && (
          <button
            onClick={onGoToSession}
            disabled={opening}
            className="pixel-btn pixel-btn-primary pixel-brackets sm:flex-1"
          >
            {opening ? "Abriendo…" : "Ir a esa sesión"}
          </button>
        )}
        <button
          onClick={onDiscard}
          disabled={opening}
          className="pixel-btn pixel-btn-danger pixel-brackets sm:flex-1"
        >
          Descartar y empezar aquí
        </button>
      </div>
    </div>
  );
}

/** Another cell's session, which blocks starting a timed one here (one
 *  session at a time), and the notice's actions on it. `session` is null when
 *  nothing blocks. Once it's discarded, Start takes the place of the notice:
 *  focus moves to `startRef` instead of being lost. */
export function useBlockingSession(
  timer: SessionTimer,
  hasTimer: boolean,
  startRef: RefObject<HTMLButtonElement | null>
) {
  const session = hasTimer ? timer.otherSession : null;
  const track = useTrackStore((s) =>
    session ? s.tracks.find((t) => t.id === session.trackId) : undefined
  );
  const [opening, setOpening] = useState(false);
  const focusStartRef = useRef(false);

  useEffect(() => {
    if (!session && focusStartRef.current) {
      focusStartRef.current = false;
      startRef.current?.focus();
    }
  }, [session, startRef]);

  return {
    session,
    track,
    opening,
    elapsedLabel: formatTime(timer.otherElapsedSeconds),
    onGoToSession: async () => {
      setOpening(true);
      // On success this modal is replaced by that cell's (keyed by cell). If the
      // week failed to load it was closed: its buttons stay disabled while it
      // fades out, so a second click can't discard the session.
      const opened = await openActiveSessionModal();
      if (!opened && useUIStore.getState().modal) setOpening(false);
    },
    onDiscard: () => {
      focusStartRef.current = true;
      timer.discardOther();
    },
  };
}
