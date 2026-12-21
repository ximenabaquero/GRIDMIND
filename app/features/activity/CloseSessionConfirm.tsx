"use client";
import { useId, useLayoutEffect, useRef, type Ref, type RefObject } from "react";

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

const buttonClass = "w-full px-4 py-2 rounded-md font-medium text-sm whitespace-nowrap transition-colors";

/** Asked before closing ActivityModal while a session has time recorded
 *  (see uiStore.requestCloseModal). Rendered in place of the modal actions.
 *  Buttons by weight: keeping the session first and widest; below it,
 *  discarding and going back. On a phone they stack in that order; from
 *  `sm` the last two share a row. (The three don't fit in one row at the
 *  modal's width without cutting the labels.) */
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
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          ref={keepRef}
          onClick={onKeep}
          className={`${buttonClass} sm:col-span-2 bg-violet-500 text-white hover:bg-violet-600`}
        >
          {isRunning ? "Seguir en segundo plano" : "Dejar en pausa"}
        </button>
        <button onClick={onDiscard} className={`${buttonClass} bg-red-500/10 text-red-400 hover:bg-red-500/20`}>
          Descartar sesión
        </button>
        <button onClick={onBack} className={`${buttonClass} bg-white/5 text-text-muted hover:bg-white/10`}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Focus while the close confirmation is shown: it moves to the confirmation
 *  (the rest of the content is inert), and backing out of it returns focus to
 *  where it was, or to the first control of `contentRef`. Layout effect: runs
 *  before the browser drops focus from the now-inert content. */
export function useCloseConfirmFocus(
  open: boolean,
  keepRef: RefObject<HTMLButtonElement | null>,
  contentRef: RefObject<HTMLElement | null>
) {
  const focusBeforeRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useLayoutEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      focusBeforeRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      keepRef.current?.focus();
    } else if (!open && wasOpenRef.current) {
      const previous = focusBeforeRef.current;
      if (previous?.isConnected) previous.focus();
      else contentRef.current?.querySelector<HTMLElement>("button:not([disabled]), input, textarea")?.focus();
      focusBeforeRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open, keepRef, contentRef]);
}
