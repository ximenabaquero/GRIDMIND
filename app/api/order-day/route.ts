import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { readOrderAnswer } from "@/app/features/today-panel/orderDay/orderAnswer";
import { MAX_ORDER_BODY_LENGTH, parseOrderPayload } from "@/app/features/today-panel/orderDay/orderPayload";
import type { OrderTask } from "@/app/features/today-panel/orderDay/orderPayload";
import { ORDER_MAX_TOKENS, buildOrderRequest } from "@/app/features/today-panel/orderDay/orderPrompt";

// "Ordéname el día": asks Claude for an order to do today's and the late tasks
// in. It runs on the server because the API key must never reach the browser,
// and only for signed-in users because every call is billed to that key. The
// browser only calls it from the user's own click, never on its own.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token or the key.
//
// The session check and the reading of Claude's errors are the same as in
// app/api/scan-tasks/route.ts.

/** Seconds the host lets this function run: more than CLAUDE_TIMEOUT_MS, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 30;
const CLAUDE_TIMEOUT_MS = 20_000;
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_API_VERSION = "2023-06-01";

const NO_SESSION_ERROR = "Tu sesión no es válida. Vuelve a iniciar sesión.";
const SESSION_CHECK_ERROR = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";
const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const NO_KEY_ERROR = "«Ordenar día con Claude» aún no está configurado: falta la clave de Anthropic en el servidor.";
const BAD_CONFIG_ERROR =
  "«Ordenar día con Claude» no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.";
const BILLING_ERROR =
  "La cuenta de Anthropic no tiene saldo o llegó a su límite de gasto. Revísala en la consola de Anthropic.";
const QUOTA_ERROR = "Se alcanzó por ahora el límite de uso de Claude. Espera un momento e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo contactar a Claude. Inténtalo de nuevo.";
const TIMEOUT_ERROR = "Claude tardó demasiado en ordenar tus tareas. Inténtalo de nuevo.";
const OVERLOADED_ERROR = "Claude no está disponible en este momento. Inténtalo de nuevo en unos minutos.";
const REQUEST_REJECTED_ERROR = "Claude no aceptó la solicitud. Revisa el saldo y el modelo de Anthropic.";
const BLOCKED_ERROR = "Claude no quiso ordenar estas tareas.";
const TRUNCATED_ERROR =
  "La respuesta de Claude quedó cortada. Inténtalo de nuevo; si se repite, revisa el modelo de Anthropic.";
const UNREADABLE_ANSWER_ERROR = "No se entendió la respuesta de Claude. Inténtalo de nuevo.";

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/** The error answer for a request without a valid Supabase session, or null. */
async function rejectWithoutSession(request: Request): Promise<Response | null> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return fail(401, NO_SESSION_ERROR);
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (data.user) return null;
    // Supabase couldn't be reached, or failed: the session may well be valid, so signing in again wouldn't help.
    const status = error?.status ?? 0;
    if (isAuthRetryableFetchError(error) || status === 429 || status >= 500) {
      console.error("[order-day] Supabase didn't answer the session check:", error?.message);
      return fail(503, SESSION_CHECK_ERROR);
    }
    return fail(401, NO_SESSION_ERROR);
  } catch (err) {
    console.error("[order-day] The session check failed:", err);
    return fail(503, SESSION_CHECK_ERROR);
  }
}

/** Reads and validates the body, or returns the error answer. */
async function readTasks(request: Request): Promise<OrderTask[] | Response> {
  // Without reading it when the header already says it is too large.
  if (Number(request.headers.get("content-length")) > MAX_ORDER_BODY_LENGTH) return fail(413, BAD_REQUEST_ERROR);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_ORDER_BODY_LENGTH) return fail(413, BAD_REQUEST_ERROR);
    body = JSON.parse(text);
  } catch {
    return fail(400, BAD_REQUEST_ERROR);
  }
  const result = parseOrderPayload(body);
  return result.ok ? result.tasks : fail(result.status, result.error);
}

/** `error.type` and `error.details.error_code` of an error body of the Claude API. */
function readClaudeError(detail: string): { type?: string; code?: string } {
  try {
    const body: unknown = JSON.parse(detail);
    const error = isRecord(body) ? body.error : undefined;
    if (!isRecord(error)) return {};
    const { type, details } = error;
    const code = isRecord(details) ? details.error_code : undefined;
    return {
      type: typeof type === "string" ? type : undefined,
      code: typeof code === "string" ? code : undefined,
    };
  } catch {
    return {};
  }
}

/** The answer for an HTTP error of the Claude API. `detail` is its body, of
 *  which only the type and the code are read: its message may change. */
function failFromClaude(status: number, detail: string): Response {
  const { type, code } = readClaudeError(detail);
  // A monthly spend cap is a 429 too, but waiting a moment doesn't lift it.
  if (status === 402 || type === "billing_error" || code === "enforced_spend_limit_reached") {
    return fail(502, BILLING_ERROR);
  }
  if (status === 429) return fail(429, QUOTA_ERROR);
  // The API gave up on the request: usually a 504, sometimes a 500.
  if (status === 504 || type === "timeout_error") return fail(504, TIMEOUT_ERROR);
  // 529 is "overloaded".
  if (status >= 500) return fail(503, OVERLOADED_ERROR);
  // A spend limit set on the account, an account without balance, or a model
  // that doesn't take this request.
  if (status === 400 || status === 413) return fail(502, REQUEST_REJECTED_ERROR);
  // 401, 403 and 404: a wrong key, one without access, an unknown model.
  return fail(502, BAD_CONFIG_ERROR);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectWithoutSession(request);
  if (rejection) return rejection;

  const tasks = await readTasks(request);
  if (tasks instanceof Response) return tasks;

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    console.error("[order-day] ANTHROPIC_API_KEY is not set");
    return fail(503, NO_KEY_ERROR);
  }
  // E.g. pasted with a line break: fetch would reject it with an error that quotes the whole key.
  if (/[^\x21-\x7E]/.test(apiKey)) {
    console.error("[order-day] ANTHROPIC_API_KEY has characters that can't be part of a key");
    return fail(502, BAD_CONFIG_ERROR);
  }
  const model = process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5-20251001";

  let answer: unknown;
  try {
    const response = await fetch(CLAUDE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": CLAUDE_API_VERSION,
      },
      body: JSON.stringify(buildOrderRequest(tasks, model)),
      // Also stops when the user leaves the page. Covers reading the body too.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(CLAUDE_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error(
        `[order-day] Claude (${model}) answered HTTP ${response.status}:`,
        detail.replaceAll(apiKey, "[key]").slice(0, 500)
      );
      return failFromClaude(response.status, detail);
    }
    const text = await response.text();
    try {
      answer = JSON.parse(text);
    } catch {
      answer = null;
    }
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      console.error(`[order-day] Claude (${model}) didn't answer in ${CLAUDE_TIMEOUT_MS} ms`);
      return fail(504, TIMEOUT_ERROR);
    }
    if (!request.signal.aborted) console.error("[order-day] The request to Claude failed:", err);
    return fail(502, NETWORK_ERROR);
  }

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
  if (result.kind === "truncated") return fail(502, TRUNCATED_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
