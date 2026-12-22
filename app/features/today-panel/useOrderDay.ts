"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_ORDER_TASKS } from "./orderDay/orderPayload";
import type { OrderDayResult } from "./orderDay/orderPayload";
import { OrderDayError, requestOrderDay } from "./orderDay/requestOrderDay";
import { buildOrderTasks } from "./orderList";
import type { PanelTask } from "./panelTasks";

const UNKNOWN_ERROR = "No se pudo ordenar el día. Inténtalo de nuevo.";

export type OrderDayState =
  | { status: "idle" }
  | { status: "loading" }
  /** `message`: written for the user. */
  | { status: "error"; message: string }
  /** `capped`: there were more tasks than one request orders. */
  | { status: "done"; result: OrderDayResult; capped: boolean };

/** "Ordéname el día". Every request is billed, so there is exactly one per call of
 *  `order`, and `order` is only for the click on the button: never an effect, a load of
 *  the page or a change of a task. While one is in flight another can't start, and it
 *  is aborted if the panel goes away. */
export function useOrderDay() {
  const [state, setState] = useState<OrderDayState>({ status: "idle" });
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  /** `toDo`: the tasks to do, as tasksToDo gives them. */
  const order = async (toDo: readonly PanelTask[]) => {
    if (inFlight.current) return;
    const request = new AbortController();
    inFlight.current = request;
    setState({ status: "loading" });
    try {
      const result = await requestOrderDay(buildOrderTasks(toDo), request.signal);
      if (request.signal.aborted) return;
      setState({ status: "done", result, capped: toDo.length > MAX_ORDER_TASKS });
    } catch (err) {
      // Aborted: the panel is gone and there is nobody to tell.
      if (request.signal.aborted) return;
      if (!(err instanceof OrderDayError)) console.error("[useOrderDay] Unexpected failure:", err);
      setState({ status: "error", message: err instanceof OrderDayError ? err.message : UNKNOWN_ERROR });
    } finally {
      if (inFlight.current === request) inFlight.current = null;
    }
  };

  /** Back to the lists, as if nothing had been ordered. */
  const clear = () => setState({ status: "idle" });

  return { state, order, clear };
}
