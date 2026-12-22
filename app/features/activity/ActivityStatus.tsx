"use client";
import { motion } from "framer-motion";
import { PixelGlyph } from "@/app/components/pixel/PixelIcon";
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
    <div className="flex items-center justify-between pb-2 border-b-2 border-border">
      <span className="text-xs text-text-secondary">{status}</span>
      {/* Only if it takes a moment: otherwise it would flash on every tap. */}
      {saving && (
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3, duration: 0 }}
          className="text-xs text-text-muted"
        >
          Guardando…
        </motion.span>
      )}
      {saved && (
        <span className="flex items-center gap-1.5 text-xs text-accent">
          <PixelGlyph char="✓" icon="check" /> Guardado
        </span>
      )}
    </div>
  );
}

/** Before a session starts: its minimum time, if the track has one. */
export function PrepareHint({ minDuration }: { minDuration?: number }) {
  return (
    <p className="text-sm text-text-secondary">
      <span aria-hidden="true" className="text-accent">* </span>
      {minDuration
        ? `La sesión debe durar al menos ${formatDuration(minDuration)}.`
        : "Todo listo para empezar la sesión."}
    </p>
  );
}

/** Why the activity can't be saved yet (e.g. the session's minimum time). */
export function BlockerHint({ message }: { message: string }) {
  return (
    <p className="pixel-box pixel-box-panel pixel-box-lavender text-xs text-accent-soft px-3 py-2 text-center">
      {message}
    </p>
  );
}

/** A failed save (B9): a human message; the data is kept for "Reintentar". */
export function SaveErrorNotice() {
  return (
    <div
      role="alert"
      className="pixel-box pixel-box-panel pixel-box-danger flex flex-col gap-1 text-sm px-3 py-2.5"
    >
      <p className="font-bold text-danger">No se pudo guardar la actividad</p>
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
      className="pixel-box pixel-box-panel pixel-box-lavender flex items-center justify-center gap-2 text-sm text-accent px-3 py-2 text-center"
    >
      <PixelGlyph char="✓" icon="check" /> Actividad guardada
    </p>
  );
}
