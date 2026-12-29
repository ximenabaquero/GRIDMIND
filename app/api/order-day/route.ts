import { readOrderAnswer } from "@/app/features/today-panel/orderDay/orderAnswer";
import { MAX_ORDER_BODY_LENGTH, parseOrderPayload } from "@/app/features/today-panel/orderDay/orderPayload";
import type { OrderTask } from "@/app/features/today-panel/orderDay/orderPayload";
import { ORDER_MAX_TOKENS, buildOrderRequest } from "@/app/features/today-panel/orderDay/orderPrompt";
import {
  TRUNCATED_ANSWER_ERROR,
  UNREADABLE_ANSWER_ERROR,
  askClaude,
  fail,
  readJsonBody,
  rejectCaller,
} from "@/app/lib/server/claude";
import type { ClaudeFeature } from "@/app/lib/server/claude";

// "Ordéname el día": asks Claude for an order to do today's and the late tasks
// in. It runs on the server because the API key must never reach the browser,
// and only for signed-in users because every call is billed to that key. The
// browser only calls it from the user's own click, never on its own.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token or the key.
//
// Who may call it, the call to Claude and the reading of its errors: app/lib/server/claude.ts.

/** Seconds the host lets this function run: more than the time Claude is given, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 30;

const CLAUDE: ClaudeFeature = {
  tag: "[order-day]",
  timeoutMs: 20_000,
  noKey: "«Ordenar día con Claude» aún no está configurado: falta la clave de Anthropic en el servidor.",
  badConfig:
    "«Ordenar día con Claude» no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.",
  timeout: "Claude tardó demasiado en ordenar tus tareas. Inténtalo de nuevo.",
};
const BLOCKED_ERROR = "Claude no quiso ordenar estas tareas.";

/** Reads and validates the body, or returns the error answer. */
async function readTasks(request: Request): Promise<OrderTask[] | Response> {
  const body = await readJsonBody(request, CLAUDE, MAX_ORDER_BODY_LENGTH);
  if (body instanceof Response) return body;
  const result = parseOrderPayload(body.json);
  return result.ok ? result.tasks : fail(result.status, result.error);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectCaller(request, CLAUDE);
  if (rejection) return rejection;

  const tasks = await readTasks(request);
  if (tasks instanceof Response) return tasks;

  const reply = await askClaude(request, CLAUDE, (model) => buildOrderRequest(tasks, model));
  if (reply instanceof Response) return reply;
  const { answer, model } = reply;

  const result = readOrderAnswer(answer, tasks);
  if (result.kind === "order") {
    if (result.cut) {
      console.error(
        `[order-day] The answer of ${model} was cut at ${ORDER_MAX_TOKENS} tokens: ` +
          `${result.result.ordered.length} of ${tasks.length} tasks ordered`
      );
    }
    return Response.json(result.result);
  }

  console.error(`[order-day] No order in the answer of ${model}: ${result.kind}`, "reason" in result ? result.reason : "");
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(502, TRUNCATED_ANSWER_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
