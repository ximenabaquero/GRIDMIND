"use client";

/** Above the content: the checklist progress or the session time, and
 *  "Guardado" once saved. Hidden when there is nothing to show. */
export function ActivityHeader({ status, saved }: { status: string | null; saved: boolean }) {
  if (!status && !saved) return null;
  return (
    <div className="flex items-center justify-between pb-2 border-b border-white/10">
      <span className="text-xs text-text-muted">{status}</span>
      {saved && <span className="text-xs text-emerald-400">✓ Guardado</span>}
    </div>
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
