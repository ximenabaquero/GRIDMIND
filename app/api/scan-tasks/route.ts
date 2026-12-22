import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_BODY_LENGTH, isRecord, parseScanPayload } from "@/app/features/scanner/scanPayload";
import type { ScanPayload } from "@/app/features/scanner/scanPayload";
import { buildClaudeRequest } from "@/app/features/scanner/scanPrompt";
import { readModelAnswer, sanitizeTasks } from "@/app/features/scanner/scannedTasks";

// Reads the tasks in a photo with Claude. It runs on the server because the
// API key must never reach the browser, and only for signed-in users because
// every call is billed to that key.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token, the key or the image.

/** Seconds the host lets this function run: more than CLAUDE_TIMEOUT_MS, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 60;
const CLAUDE_TIMEOUT_MS = 45_000;
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_API_VERSION = "2023-06-01";

const NO_SESSION_ERROR = "Tu sesión no es válida. Vuelve a iniciar sesión.";
const SESSION_CHECK_ERROR = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";
const TOO_LARGE_ERROR = "La imagen es demasiado grande. Prueba con una más pequeña.";
const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const NO_KEY_ERROR = "El escáner aún no está configurado: falta la clave de Anthropic en el servidor.";
const BAD_CONFIG_ERROR = "El escáner no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.";
const BILLING_ERROR =
  "La cuenta de Anthropic del escáner no tiene saldo o llegó a su límite de gasto. Revísala en la consola de Anthropic.";
const QUOTA_ERROR = "Se alcanzó por ahora el límite de uso de Claude. Espera un momento e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo contactar a Claude. Inténtalo de nuevo.";
const TIMEOUT_ERROR = "Claude tardó demasiado en leer la nota. Inténtalo de nuevo.";
const OVERLOADED_ERROR = "Claude no está disponible en este momento. Inténtalo de nuevo en unos minutos.";
const REQUEST_REJECTED_ERROR =
  "Claude no aceptó esta foto. Prueba con otra; si pasa con todas, revisa el saldo y el modelo de Anthropic.";
const BLOCKED_ERROR = "Claude no quiso leer esta imagen. Prueba con otra foto.";
const TRUNCATED_ERROR = "La nota tiene demasiado texto para una sola lectura. Prueba con una foto de una parte.";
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
      console.error("[scan-tasks] Supabase didn't answer the session check:", error?.message);
      return fail(503, SESSION_CHECK_ERROR);
    }
    return fail(401, NO_SESSION_ERROR);
  } catch (err) {
    console.error("[scan-tasks] The session check failed:", err);
    return fail(503, SESSION_CHECK_ERROR);
  }
}

/** Reads and validates the body, or returns the error answer. */
async function readPayload(request: Request): Promise<ScanPayload | Response> {
  // Without reading it when the header already says it is too large.
  if (Number(request.headers.get("content-length")) > MAX_BODY_LENGTH) return fail(413, TOO_LARGE_ERROR);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_LENGTH) return fail(413, TOO_LARGE_ERROR);
    body = JSON.parse(text);
  } catch {
    return fail(400, BAD_REQUEST_ERROR);
  }
  const result = parseScanPayload(body);
  return result.ok ? result.payload : fail(result.status, result.error);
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
  if (status === 413) return fail(413, TOO_LARGE_ERROR);
  // The API gave up on the request: usually a 504, sometimes a 500.
  if (status === 504 || type === "timeout_error") return fail(504, TIMEOUT_ERROR);
  // 529 is "overloaded".
  if (status >= 500) return fail(503, OVERLOADED_ERROR);
  // Usually the picture, but a spend limit set on the account is a 400 as well:
  // the message names both.
  if (status === 400) return fail(422, REQUEST_REJECTED_ERROR);
  // 401, 403 and 404: a wrong key, one without access, an unknown model.
  return fail(502, BAD_CONFIG_ERROR);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectWithoutSession(request);
  if (rejection) return rejection;

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    console.error("[scan-tasks] ANTHROPIC_API_KEY is not set");
    return fail(503, NO_KEY_ERROR);
  }
  // E.g. pasted with a line break: fetch would reject it with an error that quotes the whole key.
  if (/[^\x21-\x7E]/.test(apiKey)) {
    console.error("[scan-tasks] ANTHROPIC_API_KEY has characters that can't be part of a key");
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
      body: JSON.stringify(buildClaudeRequest(payload, model)),
      // Also stops when the user closes the scanner. Covers reading the body too.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(CLAUDE_TIMEOUT_MS)]),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error(
        `[scan-tasks] Claude (${model}) answered HTTP ${response.status}:`,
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
      console.error(`[scan-tasks] Claude (${model}) didn't answer in ${CLAUDE_TIMEOUT_MS} ms`);
      return fail(504, TIMEOUT_ERROR);
    }
    if (!request.signal.aborted) console.error("[scan-tasks] The request to Claude failed:", err);
    return fail(502, NETWORK_ERROR);
  }

  const result = readModelAnswer(answer);
  if (result.kind === "tasks") return Response.json({ tasks: sanitizeTasks(result.tasks, payload) });

  console.error(`[scan-tasks] No tasks in the answer of ${model}: ${result.kind}`, "reason" in result ? result.reason : "");
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(422, TRUNCATED_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
