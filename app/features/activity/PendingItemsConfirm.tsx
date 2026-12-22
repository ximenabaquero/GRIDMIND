"use client";
import { useRef, useState, type RefObject } from "react";
import type { Item } from "@/app/lib/types";
import { checkAllItems, countPendingItems } from "@/app/lib/cellStatus";
import { ConfirmPanel } from "./ConfirmPanel";

/** Where completing goes once every item is checked. */
type NextStep = "reflect" | "save";

interface PendingItemsOptions {
  /** Only task tracks: a session cell's checklist never decides its status. */
  enabled: boolean;
  items: Item[];
  setItems: (items: Item[]) => void;
  /** Go to the reflection step. */
  reflect: () => void;
  /** Complete the activity with these items (useCompleteActivity.complete). */
  complete: (items: Item[]) => void;
  /** Save the checklist as it is: the cell stays in progress. */
  saveProgress: () => void;
}

/** The done rule (app/lib/cellStatus.ts) in the activity modal: a task cell
 *  with items is done only when every item is checked, so completing one with
 *  unchecked items asks first. `finish` replaces "go to reflect" and "save"
 *  in the capture actions; while `open`, PendingItemsConfirm replaces them. */
export function usePendingItems({ enabled, items, setItems, reflect, complete, saveProgress }: PendingItemsOptions) {
  const [next, setNext] = useState<NextStep | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const count = enabled ? countPendingItems(items) : 0;

  const go = (step: NextStep, withItems: Item[]) => (step === "reflect" ? reflect() : complete(withItems));

  return {
    open: next !== null,
    primaryRef,
    /** Continue to `step`, or ask first while items are unchecked. */
    finish: (step: NextStep) => (count > 0 ? setNext(step) : go(step, items)),
    confirm: {
      count,
      next: next ?? "save",
      primaryRef,
      onCheckAll: () => {
        const checked = checkAllItems(items, Date.now());
        setItems(checked);
        setNext(null);
        go(next ?? "save", checked);
      },
      onSaveProgress: () => {
        setNext(null);
        saveProgress();
      },
      onBack: () => setNext(null),
    },
  };
}

interface PendingItemsConfirmProps {
  /** Items not checked yet (≥ 1). */
  count: number;
  /** What "check them all" leads to: the reflection step, or saving. */
  next: NextStep;
  primaryRef: RefObject<HTMLButtonElement | null>;
  onCheckAll: () => void;
  onSaveProgress: () => void;
  onBack: () => void;
}

/** Asked when completing a task cell that still has unchecked items.
 *  Rendered in place of the modal actions (see usePendingItems). */
export function PendingItemsConfirm({ count, next, primaryRef, onCheckAll, onSaveProgress, onBack }: PendingItemsConfirmProps) {
  return (
    <ConfirmPanel
      title={count === 1 ? "¿Marcar la pendiente como hecha?" : `¿Marcar las ${count} pendientes como hechas?`}
      description="Un día con tareas cuenta como hecho cuando todas están marcadas. También puedes guardar el avance sin completarlo."
      primary={{ label: next === "reflect" ? "Marcar y continuar" : "Marcar y guardar", onClick: onCheckAll }}
      primaryRef={primaryRef}
      secondary={{ label: "Guardar sin completar", onClick: onSaveProgress }}
      cancel={{ label: "Volver", onClick: onBack }}
    />
  );
}
