import { splitGraphemes } from "@/app/lib/graphemes";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { cleanTaskText } from "@/app/features/scanner/scannedTasks";

// The request and the answer of app/api/order-day ("Ordéname el día"), shared by
// the server and the browser.

/** The most tasks one request orders: the answer has a hard token limit
 *  (ORDER_MAX_TOKENS in orderPrompt.ts) and each task takes some 30 of them. */
export const MAX_ORDER_TASKS = 15;
/** With fewer there is nothing to order. */
export const MIN_ORDER_TASKS = 2;
/** A task's key: the caller's own, returned as it came. */
export const MAX_ORDER_ID_LENGTH = 120;
export const MAX_TRACK_NAME_LENGTH = 60;
/** MAX_ORDER_TASKS tasks at their longest are some 7 KB of JSON, or several times that when written in emojis. */
export const MAX_ORDER_BODY_LENGTH = 64_000;

/** One task still to do, as it is sent. Nothing else of the user's leaves the browser. */
export interface OrderTask {
  id: string;
  text: string;
  /** The track's name. */
  track: string;
  /** It is from a day before today. */
  overdue: boolean;
}

export interface OrderedTask {
  id: string;
  /** Why it goes there: one short sentence in Spanish. May be empty. */
  reason: string;
}

export interface OrderDayResult {
  /** The suggested order. Every id is one that was sent, once; some may be missing. */
  ordered: OrderedTask[];
  tip?: string;
}

export type ParsedOrderPayload = { ok: true; tasks: OrderTask[] } | { ok: false; status: number; error: string };

const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const TOO_MANY_ERROR = `Solo se pueden ordenar ${MAX_ORDER_TASKS} tareas a la vez.`;
const TOO_FEW_ERROR = `Hacen falta al menos ${MIN_ORDER_TASKS} tareas sin hacer para ordenarlas.`;

/** One line, without control or text-direction characters, cut to `max` characters. */
export function cleanLine(text: string, max: number): string {
  return splitGraphemes(cleanTaskText(text)).slice(0, max).join("").trim();
}

/** Checks the body of a request: only the four known fields of each task are
 *  kept, with their texts cleaned. A task without text is left out. */
export function parseOrderPayload(body: unknown): ParsedOrderPayload {
  const bad: ParsedOrderPayload = { ok: false, status: 400, error: BAD_REQUEST_ERROR };
  if (!isRecord(body) || !Array.isArray(body.tasks)) return bad;
  if (body.tasks.length > MAX_ORDER_TASKS) return { ok: false, status: 400, error: TOO_MANY_ERROR };

  const tasks: OrderTask[] = [];
  const ids = new Set<string>();
  for (const item of body.tasks) {
    if (!isRecord(item)) return bad;
    const { id, text, track, overdue } = item;
    if (typeof id !== "string" || typeof text !== "string" || typeof track !== "string") return bad;
    if (typeof overdue !== "boolean") return bad;
    if (id === "" || id.length > MAX_ORDER_ID_LENGTH || /\p{Cc}/u.test(id) || ids.has(id)) return bad;
    ids.add(id);
    const cleanText = cleanTaskText(text);
    if (!cleanText) continue;
    tasks.push({ id, text: cleanText, track: cleanLine(track, MAX_TRACK_NAME_LENGTH), overdue });
  }
  if (tasks.length < MIN_ORDER_TASKS) return { ok: false, status: 400, error: TOO_FEW_ERROR };
  return { ok: true, tasks };
}
