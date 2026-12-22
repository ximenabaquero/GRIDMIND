"use client";
import { create } from "zustand";
import { MAX_ORDER_TASKS } from "./orderDay/orderPayload";
import { OrderDayError, requestOrderDay } from "./orderDay/requestOrderDay";
import { buildOrderTasks, canReuseOrder } from "./orderList";
import type { SavedOrder } from "./orderList";
import type { PanelTask } from "./panelTasks";

// "Ordéname el día" is billed by the request, so an order that arrived is kept and shown
// again for as long as it answers what would be asked (canReuseOrder). It is kept in
// memory only: it holds the texts of the user's tasks, and it is gone with the page.
//
// The request lives here too, not in the panel: the calendar view unmounts the panel, and
// an answer that is on its way was paid for already. It is kept when it arrives, and no
// second one can be asked for meanwhile, wherever the user is by then.

interface OrderMemoryState {
  /** The last order that arrived well. A failed request leaves it as it was. */
  saved: SavedOrder | null;
  /** Whether the order is what the panel shows, and how it got there: "new", it was just
   *  asked for; "saved", it was shown again without asking. null: the lists are shown.
   *  Kept here so the panel comes back as it was left. */
  view: "new" | "saved" | null;
  /** A request is on its way: one at a time. */
  asking: boolean;
  /** What went wrong the last time it was asked for, written for the user. */
  error: string | null;
}

export const useOrderMemory = create<OrderMemoryState>(() => ({ saved: null, view: null, asking: false, error: null }));

/** Back to the lists. The order stays saved for the next time it is asked for. */
export const closeOrder = () => useOrderMemory.setState({ view: null });

const UNKNOWN_ERROR = "No se pudo ordenar el día. Inténtalo de nuevo.";

/** How asking for an order ended. `busy`: another request was on its way, nothing was
 *  done. `error`: a message written for the user, also left in the store. */
export type OrderOutcome =
  | { kind: "reused" }
  | { kind: "ordered" }
  | { kind: "busy" }
  | { kind: "error"; message: string };

/** The click on "Ordéname el día": shows the saved order if it still serves, without
 *  sending anything; otherwise asks for one, ONCE, and saves it if it arrives well.
 *  `toDo`: the tasks to do, as tasksToDo gives them. Never rejects. */
export async function askForOrder(todayKey: string, toDo: readonly PanelTask[]): Promise<OrderOutcome> {
  const { saved, asking } = useOrderMemory.getState();
  if (asking) return { kind: "busy" };
  const tasks = buildOrderTasks(toDo);
  if (canReuseOrder(saved, todayKey, tasks)) {
    useOrderMemory.setState({ view: "saved", error: null });
    return { kind: "reused" };
  }
  useOrderMemory.setState({ asking: true, error: null });
  try {
    const result = await requestOrderDay(tasks);
    useOrderMemory.setState({
      saved: { todayKey, sent: tasks, result, capped: toDo.length > MAX_ORDER_TASKS },
      view: "new",
      asking: false,
    });
    return { kind: "ordered" };
  } catch (err) {
    if (!(err instanceof OrderDayError)) console.error("[orderMemory] Unexpected failure:", err);
    const message = err instanceof OrderDayError ? err.message : UNKNOWN_ERROR;
    useOrderMemory.setState({ asking: false, error: message });
    return { kind: "error", message };
  }
}
