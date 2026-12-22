"use client";
import { motion } from "framer-motion";
import { formatDuration } from "./activityLogic";

/** Above the content: the checklist progress or the session time, and how its save is
 *  going. Hidden when there is nothing to show. */
export function ActivityHeader({
  status,
  saving = false,
  saved = false,
}: {
  status: string | null;
  /** Something is on its way to the database. */
  saving?: boolean;
  saved?: boolean;
}) {
  if (!status && !saved) return null;
  return (
    <div className="flex items-center justify-between pb-2 border-b border-white/10">
      <span className="text-xs text-text-muted">{status}</span>
      {/* Only if it takes a moment: otherwise it would flash on every tap. */}
      {saving && (
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3, duration: 0.15 }}
          className="text-xs text-text-muted"
        >
          Guardando…
        </motion.span>
      )}
      {saved && <span className="text-xs text-emerald-400">✓ Guardado</span>}
    </div>
  );
}

/** Before a session starts: its minimum time, if the track has one. */
export function PrepareHint({ minDuration }: { minDuration?: number }) {
  return (
    <p className="text-sm text-text-muted">
      {minDuration
        ? `La sesión debe durar al menos ${formatDuration(minDuration)}.`
        : "Todo listo para empezar la sesión."}
    </p>
  );
}

/** Why the activity can't be saved yet (e.g. the session's minimum time). */
export function BlockerHint({ message }: { message: string }) {
  return (
    <p className="text-xs text-amber-300 bg-amber-400/10 border border-amber-400/20 rounded-md px-3 py-2 text-center">
      {message}
    </p>
  );
}

/** A failed save (B9): a human message; the data is kept for "Reintentar". */
export function SaveErrorNotice() {
  return (
    <div
      role="alert"
      className="flex flex-col gap-1 text-sm bg-red-400/10 border border-red-400/20 rounded-md px-3 py-2.5"
    >
      <p className="font-medium text-red-400">No se pudo guardar la actividad</p>
      <p className="text-xs text-text-secondary">
        Revisa tu conexión e inténtalo de nuevo. No se perdió nada de lo que escribiste.
      </p>
    </div>
  );
}

export function SavedNotice() {
  return (
    <p
      role="status"
      className="text-sm text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 rounded-md px-3 py-2 text-center"
    >
      ✓ Actividad guardada
    </p>
  );
}
