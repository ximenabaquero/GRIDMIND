"use client";
import { useId, type Ref } from "react";

interface CloseSessionConfirmProps {
  /** Recorded time, already formatted (e.g. "05:12"). */
  elapsedLabel: string;
  isRunning: boolean;
  /** Receives focus when the confirmation appears. */
  keepRef?: Ref<HTMLButtonElement>;
  /** Close the modal and keep the session (running or paused) for later. */
  onKeep: () => void;
  /** Close the modal and drop the session. */
  onDiscard: () => void;
  /** Stay in the modal. */
  onBack: () => void;
}

/** Asked before closing ActivityModal while a session has time recorded
 *  (see uiStore.requestCloseModal). Rendered in place of the modal actions. */
export function CloseSessionConfirm({
  elapsedLabel,
  isRunning,
  keepRef,
  onKeep,
  onDiscard,
  onBack,
}: CloseSessionConfirmProps) {
  const id = useId();
  return (
    <div
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      className="flex flex-col gap-3 rounded-md border border-violet-500/25 bg-violet-500/5 p-3"
    >
      <div className="flex flex-col gap-1">
        <p id={`${id}-title`} className="text-sm font-medium text-text-primary">
          ¿Cerrar esta sesión?
        </p>
        <p id={`${id}-desc`} className="text-xs text-text-muted">
          Tiempo registrado: {elapsedLabel}.{" "}
          {isRunning
            ? "Puede seguir corriendo con la ventana cerrada, o puedes descartarla."
            : "Puede quedar en pausa para después, o puedes descartarla."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          ref={keepRef}
          onClick={onKeep}
          className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500 text-white hover:bg-violet-600 transition-colors whitespace-nowrap"
        >
          {isRunning ? "Seguir en segundo plano" : "Dejar en pausa"}
        </button>
        <button
          onClick={onDiscard}
          className="px-4 py-2 rounded-md font-medium text-sm bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
        >
          Descartar sesión
        </button>
        <button
          onClick={onBack}
          className="px-4 py-2 rounded-md font-medium text-sm bg-white/5 text-text-muted hover:bg-white/10 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
