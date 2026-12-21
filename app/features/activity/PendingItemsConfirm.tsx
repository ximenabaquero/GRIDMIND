"use client";
import { useId } from "react";

interface PendingItemsConfirmProps {
  /** Items not checked yet (≥ 1). */
  count: number;
  /** Check every pending item and complete the activity. */
  onCheckAll: () => void;
  /** Save the checklist as it is: the cell stays in progress. */
  onSaveProgress: () => void;
  /** Go back to editing. */
  onBack: () => void;
}

/** Asked when completing a task cell that still has unchecked items: under the
 *  done rule (app/lib/cellStatus.ts) a cell with items is done only when every
 *  item is checked. Rendered in place of ActivityModal's actions. */
export function PendingItemsConfirm({ count, onCheckAll, onSaveProgress, onBack }: PendingItemsConfirmProps) {
  const id = useId();
  return (
    <div
      role="alertdialog"
      data-pending-items={count}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      className="flex flex-col gap-3 rounded-md border border-violet-500/25 bg-violet-500/5 p-3"
    >
      <div className="flex flex-col gap-1">
        <p id={`${id}-title`} className="text-sm font-medium text-text-primary">
          {count === 1 ? "¿Marcar la pendiente como hecha?" : `¿Marcar las ${count} pendientes como hechas?`}
        </p>
        <p id={`${id}-desc`} className="text-xs text-text-muted">
          Un día con tareas cuenta como hecho cuando todas están marcadas. También puedes guardar
          el avance sin completarlo.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          autoFocus
          onClick={onCheckAll}
          className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors whitespace-nowrap"
        >
          Marcar y completar
        </button>
        <button
          onClick={onSaveProgress}
          className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-primary hover:bg-white/10 transition-colors"
        >
          Guardar sin completar
        </button>
        <button
          onClick={onBack}
          className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
        >
          Volver
        </button>
      </div>
    </div>
  );
}
