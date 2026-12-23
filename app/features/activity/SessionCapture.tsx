"use client";
import { SESSION_AUTO_PAUSED_MESSAGE } from "@/app/store/activeSessionStore";
import { PixelGlyph } from "@/app/components/pixel/PixelIcon";
import { formatTime, type SessionTimer } from "./activityLogic";
import { MetricField } from "./MetricField";

interface SessionCaptureProps {
  /** The cell's timer (useSessionTimer), owned by ActivityModal. */
  timer: SessionTimer;
  hasTimer: boolean;
  /** Set when the track measures something during the session (e.g. BPM). */
  metric?: { label?: string; value: string; onChange: (value: string) => void };
}

/** A session in progress: its timer with pause/resume, and the metric field.
 *  The time shown always comes from the session's timestamps. A session that
 *  ran 4 h without a pause was paused there (activeSessionStore): a notice
 *  says why, until "Entendido", resuming, or saving/discarding it. */
export function SessionCapture({ timer, hasTimer, metric }: SessionCaptureProps) {
  return (
    <div className="flex flex-col gap-4">
      {timer.wasAutoPaused && (
        <div
          role="status"
          className="pixel-box pixel-box-panel pixel-box-lavender flex items-start justify-between gap-3 text-xs text-accent-soft px-3 py-2"
        >
          <p>
            {SESSION_AUTO_PAUSED_MESSAGE} Reanúdala si sigues con ella, o guárdala.
          </p>
          <button
            onClick={timer.acknowledgeAutoPause}
            className="shrink-0 px-1 py-1 pointer-coarse:min-h-10 font-bold text-text-primary underline underline-offset-4 hover:text-accent"
          >
            Entendido
          </button>
        </div>
      )}
      {hasTimer && (
        <div className="flex flex-col items-center gap-3">
          <div role="timer" className="font-pixel text-5xl leading-none text-accent tabular-nums">
            {formatTime(timer.elapsedSeconds)}
          </div>
          <button
            onClick={timer.toggle}
            className={`pixel-btn pixel-brackets mr-1 mb-1 ${timer.isRunning ? "" : "pixel-btn-primary"}`}
          >
            {timer.isRunning ? (
              <>
                <PixelGlyph char="⏸" icon="pause" /> Pausar
              </>
            ) : (
              <>
                <PixelGlyph char="▶" icon="play" /> Reanudar
              </>
            )}
          </button>
        </div>
      )}
      {metric && <MetricField label={metric.label} value={metric.value} onChange={metric.onChange} />}
    </div>
  );
}
