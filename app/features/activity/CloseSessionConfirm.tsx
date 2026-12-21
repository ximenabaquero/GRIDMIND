"use client";
import type { Ref } from "react";
import { ConfirmPanel } from "./ConfirmPanel";

interface CloseSessionConfirmProps {
  /** Recorded time, already formatted (e.g. "05:12"). */
  elapsedLabel: string;
  isRunning: boolean;
  /** Receives focus when the confirmation appears (useConfirmFocus). */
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
  return (
    <ConfirmPanel
      title="¿Cerrar esta sesión?"
      description={
        <>
          Tiempo registrado: {elapsedLabel}.{" "}
          {isRunning
            ? "Puede seguir corriendo con la ventana cerrada, o puedes descartarla."
            : "Puede quedar en pausa para después, o puedes descartarla."}
        </>
      }
      primary={{ label: isRunning ? "Seguir en segundo plano" : "Dejar en pausa", onClick: onKeep }}
      primaryRef={keepRef}
      secondary={{ label: "Descartar sesión", onClick: onDiscard, tone: "danger" }}
      cancel={{ label: "Cancelar", onClick: onBack }}
    />
  );
}
