"use client";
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
 *  The time shown always comes from the session's timestamps. */
export function SessionCapture({ timer, hasTimer, metric }: SessionCaptureProps) {
  return (
    <div className="flex flex-col gap-4">
      {hasTimer && (
        <div className="flex flex-col items-center gap-3">
          <div role="timer" className="text-5xl font-bold text-violet-400 font-mono">
            {formatTime(timer.elapsedSeconds)}
          </div>
          <button
            onClick={timer.toggle}
            className={`px-4 py-2 rounded-md font-medium text-sm transition-colors ${
              timer.isRunning
                ? "bg-white/10 text-text-primary hover:bg-white/15"
                : "bg-green-500 text-white hover:bg-green-600"
            }`}
          >
            {timer.isRunning ? "⏸ Pausar" : "▶ Reanudar"}
          </button>
        </div>
      )}
      {metric && <MetricField label={metric.label} value={metric.value} onChange={metric.onChange} />}
    </div>
  );
}
