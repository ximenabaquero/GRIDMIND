import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { sanitizeOrder } from "./orderAnswer";
import type { OrderDayResult, OrderTask } from "./orderPayload";

/** An error whose message is already written for the user. */
export class OrderDayError extends Error {
  name = "OrderDayError";
}

/** Longer than the server's own limit (maxDuration in the route): only a stalled connection gets here. */
const TIMEOUT_MS = 40_000;

const SESSION_ERROR = "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudieron enviar tus tareas. Revisa tu conexión e inténtalo de nuevo.";
const TIMEOUT_ERROR = "Ordenar el día está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.";
const UNKNOWN_ERROR = "No se pudo ordenar el día. Inténtalo de nuevo.";

async function readAccessToken(): Promise<string> {
  try {
    return await getAccessToken();
  } catch (err) {
    console.error("[requestOrderDay] Failed to read the session:", err);
    throw new OrderDayError(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : SESSION_ERROR);
  }
}

/** Asks app/api/order-day, which asks Claude, for an order to do `tasks` in.
 *  Each call is billed: only ever call it from the user's own click.
 *  Rejects with an OrderDayError, or with the abort when `signal` is aborted. */
export async function requestOrderDay(tasks: readonly OrderTask[], signal?: AbortSignal): Promise<OrderDayResult> {
  const token = await readAccessToken();
  // Only these four fields leave the browser, whatever else the objects carry.
  const payload = { tasks: tasks.map(({ id, text, track, overdue }) => ({ id, text, track, overdue })) };

  const request = new AbortController();
  const abort = () => request.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timer = setTimeout(abort, TIMEOUT_MS);

  let response: Response;
  let body: unknown;
  try {
    response = await fetch("/api/order-day", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: request.signal,
    });
    // The host may answer an error page of its own instead of our JSON.
    const text = await response.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    console.error("[requestOrderDay] The request failed:", err);
    throw new OrderDayError(request.signal.aborted ? TIMEOUT_ERROR : NETWORK_ERROR);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }

  if (response.ok) {
    // Checked on the server already; here it also gives the answer its type.
    const sent = new Set(tasks.map((task) => task.id));
    const result = sanitizeOrder(body, (id) => (sent.has(id) ? id : undefined));
    if (result) return result;
  }
  if (!response.ok && isRecord(body) && typeof body.error === "string") throw new OrderDayError(body.error);
  console.error(`[requestOrderDay] Unexpected answer (HTTP ${response.status})`);
  throw new OrderDayError(UNKNOWN_ERROR);
}
