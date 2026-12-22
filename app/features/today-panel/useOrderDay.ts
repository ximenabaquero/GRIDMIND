"use client";
import { useEffect } from "react";
import { applyOrder, buildOrderTasks, canReuseOrder } from "./orderList";
import type { OrderedTasks } from "./orderList";
import { askForOrder, closeOrder, useOrderMemory } from "./orderMemory";
import type { PanelTask } from "./panelTasks";

export interface OrderView extends OrderedTasks {
  tip?: string;
  /** More tasks were to do than one request orders. */
  capped: boolean;
  /** It was shown again from memory: nothing was sent for it this time. */
  reused: boolean;
}

/** "Ordéname el día". Every request is billed, so there is one per call of `order` at
 *  most, and `order` is only for the click on the button: never an effect, a load of the
 *  page or a change of a task. While one is on its way another can't start, even if the
 *  panel went away and came back meanwhile, and its answer is kept either way. And none
 *  at all when the last order still serves: it is shown again as it is. All of it is in
 *  orderMemory; this only reads it for the panel.
 *
 *  `toDo`: the tasks to do, as tasksToDo gives them; null while they aren't known. */
export function useOrderDay(todayKey: string, toDo: readonly PanelTask[] | null) {
  const saved = useOrderMemory((s) => s.saved);
  const view = useOrderMemory((s) => s.view);
  const asking = useOrderMemory((s) => s.asking);
  const error = useOrderMemory((s) => s.error);

  // The order laid over what is to do now. Without one of its tasks left there is
  // nothing to show: the lists come back.
  const laid = view && saved && toDo && saved.todayKey === todayKey ? applyOrder(saved.result, toDo) : null;
  const shown: OrderView | null =
    laid && saved && laid.ordered.length > 0
      ? { ...laid, tip: saved.result.tip, capped: saved.capped, reused: view === "saved" }
      : null;

  // ...and they stay: a task of the order that is unchecked later doesn't bring it back.
  const gone = view !== null && toDo !== null && shown === null;
  useEffect(() => {
    if (gone) closeOrder();
  }, [gone]);

  return {
    /** The order to show instead of the lists, if any. */
    shown,
    ordering: asking,
    /** What went wrong the last time, written for the user. */
    error,
    /** The next click costs nothing: the saved order still answers it. */
    ready: toDo !== null && canReuseOrder(saved, todayKey, buildOrderTasks(toDo)),
    order: () => {
      if (toDo) void askForOrder(todayKey, toDo);
    },
    /** Back to the lists. The order stays saved. */
    clear: closeOrder,
  };
}
