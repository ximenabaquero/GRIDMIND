import { isRecord } from "@/app/features/scanner/scanPayload";
import { cleanLine } from "./orderPayload";
import type { OrderDayResult, OrderTask, OrderedTask } from "./orderPayload";
import { promptId } from "./orderPrompt";

// Reading an order that came from outside: the model's answer on the server, and
// the server's answer in the browser. Neither is trusted.

export const MAX_REASON_LENGTH = 110;
export const MAX_TIP_LENGTH = 160;

/** The order in `raw`, checked: only known tasks, each once, with one-line
 *  texts. `idOf` gives the task of an entry's id, and `lineIn` names the field an
 *  entry has its line in: `note` in the model's answer (see orderPrompt.ts). Null
 *  when no entry is left. */
export function sanitizeOrder(
  raw: unknown,
  idOf: (id: string) => string | undefined,
  lineIn: "reason" | "note" = "reason"
): OrderDayResult | null {
  if (!isRecord(raw) || !Array.isArray(raw.ordered)) return null;
  const ordered: OrderedTask[] = [];
  const seen = new Set<string>();
  for (const entry of raw.ordered) {
    if (!isRecord(entry) || typeof entry.id !== "string") continue;
    const id = idOf(entry.id);
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const line = entry[lineIn];
    ordered.push({ id, reason: typeof line === "string" ? cleanLine(line, MAX_REASON_LENGTH) : "" });
  }
  if (ordered.length === 0) return null;
  const tip = typeof raw.tip === "string" ? cleanLine(raw.tip, MAX_TIP_LENGTH) : "";
  return tip ? { ordered, tip } : { ordered };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What arrived whole of a JSON answer that the token limit cut: its entries up
 *  to the last complete one. The tip comes last, so it is lost. */
function parseCutJson(text: string): unknown {
  for (let end = text.lastIndexOf("}"); end > 0; end = text.lastIndexOf("}", end - 1)) {
    const parsed = parseJson(`${text.slice(0, end + 1)}]}`);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

/** What came out of an answer of the Messages API. */
export type OrderAnswer =
  /** `cut`: the token limit ended it early, and only its first tasks are ordered. */
  | { kind: "order"; result: OrderDayResult; cut: boolean }
  /** Claude declined. `reason` is the category, if it gave one. */
  | { kind: "blocked"; reason: string }
  /** Cut before even one task was complete. */
  | { kind: "truncated" }
  | { kind: "malformed" };

/** Reads the JSON body of a Messages API answer to buildOrderRequest(tasks). */
export function readOrderAnswer(body: unknown, tasks: readonly OrderTask[]): OrderAnswer {
  if (!isRecord(body)) return { kind: "malformed" };
  if (body.stop_reason === "refusal") {
    const category = isRecord(body.stop_details) ? body.stop_details.category : undefined;
    return { kind: "blocked", reason: typeof category === "string" ? category : "refusal" };
  }
  const cut = body.stop_reason === "max_tokens";
  // With any other reason the text may not follow the schema.
  if (!cut && body.stop_reason !== "end_turn") return { kind: "malformed" };

  // The answer may begin with "thinking" blocks.
  const blocks: unknown[] = Array.isArray(body.content) ? body.content : [];
  const text = blocks
    .map((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("")
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, "");

  const ids = new Map(tasks.map((task, i) => [promptId(i), task.id]));
  const parsed = parseJson(text) ?? (cut ? parseCutJson(text) : undefined);
  const result = sanitizeOrder(parsed, (id) => ids.get(id.trim()), "note");
  if (result) return { kind: "order", result, cut };
  return cut ? { kind: "truncated" } : { kind: "malformed" };
}
