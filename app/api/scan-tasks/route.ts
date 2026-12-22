import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { MAX_BODY_LENGTH, parseScanPayload } from "@/app/features/scanner/scanPayload";
import type { ScanPayload } from "@/app/features/scanner/scanPayload";
import { buildGeminiRequest } from "@/app/features/scanner/scanPrompt";
import { readModelAnswer, sanitizeTasks } from "@/app/features/scanner/scannedTasks";

// Reads the tasks in a photo with Gemini. It runs on the server because the
// API key must never reach the browser, and only for signed-in users because
// every call spends that key's quota.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token, the key or the image.

/** Seconds the host lets this function run: more than GEMINI_TIMEOUT_MS, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 60;
const GEMINI_TIMEOUT_MS = 45_000;

const NO_SESSION_ERROR = "Tu sesión no es válida. Vuelve a iniciar sesión.";
const SESSION_CHECK_ERROR = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";
const TOO_LARGE_ERROR = "La imagen es demasiado grande. Prueba con una más pequeña.";
const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const NO_KEY_ERROR = "El escáner aún no está configurado: falta la clave de Gemini en el servidor.";
const BAD_CONFIG_ERROR = "El escáner no está bien configurado en el servidor: revisa la clave y el modelo de Gemini.";
const QUOTA_ERROR = "Se agotó por ahora la cuota de lectura. Espera un momento e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo contactar a Gemini. Inténtalo de nuevo.";
const TIMEOUT_ERROR = "Gemini tardó demasiado en leer la nota. Inténtalo de nuevo.";
const OVERLOADED_ERROR = "Gemini no está disponible en este momento. Inténtalo de nuevo en unos minutos.";
const IMAGE_REJECTED_ERROR = "Gemini no pudo abrir esta imagen. Prueba con otra foto.";
const BLOCKED_ERROR = "Gemini no quiso leer esta imagen. Prueba con otra foto.";
const TRUNCATED_ERROR = "La nota tiene demasiado texto para una sola lectura. Prueba con una foto de una parte.";
const UNREADABLE_ANSWER_ERROR = "No se entendió la respuesta de Gemini. Inténtalo de nuevo.";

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

/** The answer for an HTTP error of Gemini. `detail` is its body. */
function failFromGemini(status: number, detail: string): Response {
  if (status === 429) return fail(429, QUOTA_ERROR);
  if (status >= 500) return fail(503, OVERLOADED_ERROR);
  // A wrong key is a 400 too; 403 and 404 are a key without access and an unknown model.
  if (status === 400 && !/API[_ ]key/i.test(detail)) return fail(422, IMAGE_REJECTED_ERROR);
  return fail(502, BAD_CONFIG_ERROR);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectWithoutSession(request);
  if (rejection) return rejection;

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error("[scan-tasks] GEMINI_API_KEY is not set");
    return fail(503, NO_KEY_ERROR);
  }
  // E.g. pasted with a line break: fetch would reject it with an error that quotes the whole key.
  if (/[^\x21-\x7E]/.test(apiKey)) {
    console.error("[scan-tasks] GEMINI_API_KEY has characters that can't be part of a key");
    return fail(502, BAD_CONFIG_ERROR);
  }
  const model = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";

  let answer: unknown;
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(buildGeminiRequest(payload)),
        // Also stops when the user closes the scanner. Covers reading the body too.
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(GEMINI_TIMEOUT_MS)]),
      }
    );
    if (!response.ok) {
      const detail = await response.text();
      console.error(
        `[scan-tasks] Gemini (${model}) answered HTTP ${response.status}:`,
        detail.replaceAll(apiKey, "[key]").slice(0, 500)
      );
      return failFromGemini(response.status, detail);
    }
    const text = await response.text();
    try {
      answer = JSON.parse(text);
    } catch {
      answer = null;
    }
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      console.error(`[scan-tasks] Gemini (${model}) didn't answer in ${GEMINI_TIMEOUT_MS} ms`);
      return fail(504, TIMEOUT_ERROR);
    }
    if (!request.signal.aborted) console.error("[scan-tasks] The request to Gemini failed:", err);
    return fail(502, NETWORK_ERROR);
  }

  const result = readModelAnswer(answer);
  if (result.kind === "tasks") return Response.json({ tasks: sanitizeTasks(result.tasks, payload) });

  console.error(`[scan-tasks] No tasks in the answer of ${model}: ${result.kind}`, "reason" in result ? result.reason : "");
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(422, TRUNCATED_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
