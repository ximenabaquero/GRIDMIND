import { isRecord } from "@/app/features/scanner/scanPayload";
import { accountsIn, isListed, readCaller } from "@/app/lib/server/caller";

// What the routes that ask Claude share (the scanner, the importer, "Ordéname el día" and the
// boss's weekly report): who may call them, how the request reaches the Messages API and how
// its failures are told to the user. Each route keeps what is its own: what it accepts, the
// request it builds and how it reads the answer.
//
// They run on the server because the API key must never reach the browser, and only for the
// accounts ANTHROPIC_ALLOWED_EMAILS names because every call is billed to that key.
//
// Every failure answers { error } with a short message for the user; the details only go to
// the server log, without the token, the key or what the user sent.

/** The model when ANTHROPIC_MODEL names none. */
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";
const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_API_VERSION = "2023-06-01";

export const BAD_REQUEST_ERROR = "La solicitud no es válida.";
export const TRUNCATED_ANSWER_ERROR =
  "La respuesta de Claude quedó cortada. Inténtalo de nuevo; si se repite, revisa el modelo de Anthropic.";
export const UNREADABLE_ANSWER_ERROR = "No se entendió la respuesta de Claude. Inténtalo de nuevo.";
const BILLING_ERROR =
  "La cuenta de Anthropic no tiene saldo o llegó a su límite de gasto. Revísala en la consola de Anthropic.";
const QUOTA_ERROR = "Se alcanzó por ahora el límite de uso de Claude. Espera un momento e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo contactar a Claude. Inténtalo de nuevo.";
const OVERLOADED_ERROR = "Claude no está disponible en este momento. Inténtalo de nuevo en unos minutos.";
const REQUEST_REJECTED_ERROR = "Claude no aceptó la solicitud. Revisa el saldo y el modelo de Anthropic.";
const NO_ACCOUNTS_ERROR = "Falta decir en el servidor qué cuentas pueden usar Claude (ANTHROPIC_ALLOWED_EMAILS).";
const NOT_ALLOWED_ERROR = "Tu cuenta no tiene permiso para usar las funciones de Claude aquí.";

/** What one route gives Claude and says to the user. */
export interface ClaudeFeature {
  /** Starts its lines of the server log: "[order-day]". */
  tag: string;
  /** How long Claude is given. Less than the route's `maxDuration`, so that a slow answer ends
   *  in our message and not in the host's error page. */
  timeoutMs: number;
  noKey: string;
  badConfig: string;
  timeout: string;
  /** Only where the message names the feature. */
  billing?: string;
  /** Where the user sends something of their own (a photo, a document). A request Claude
   *  doesn't take is then usually about that, and is told as such: a 413 and a 422, not a 502. */
  content?: { tooLarge: string; rejected?: string };
}

export function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

/** The error answer for a request these routes don't serve, or null: one without a session, or
 *  from an account that ANTHROPIC_ALLOWED_EMAILS doesn't name (emails separated by commas, or
 *  "*" for every account). Nobody while it is empty: anyone with a Google account can sign in
 *  to the app, and every call is billed to whoever runs it. */
export async function rejectCaller(request: Request, feature: ClaudeFeature): Promise<Response | null> {
  const who = await readCaller(request, feature.tag);
  if (!who.ok) return fail(who.status, who.error);
  const allowed = accountsIn(process.env.ANTHROPIC_ALLOWED_EMAILS);
  if (allowed.length === 0) {
    console.error(`${feature.tag} ANTHROPIC_ALLOWED_EMAILS is not set`);
    return fail(503, NO_ACCOUNTS_ERROR);
  }
  return isListed(allowed, who.caller) ? null : fail(403, NOT_ALLOWED_ERROR);
}

/** The JSON in the request's body, or the error answer. */
export async function readJsonBody(
  request: Request,
  feature: ClaudeFeature,
  maxLength: number
): Promise<{ json: unknown } | Response> {
  const tooLarge = feature.content?.tooLarge ?? BAD_REQUEST_ERROR;
  // Without reading it when the header already says it is too large.
  if (Number(request.headers.get("content-length")) > maxLength) return fail(413, tooLarge);
  try {
    const text = await request.text();
    if (text.length > maxLength) return fail(413, tooLarge);
    return { json: JSON.parse(text) };
  } catch {
    return fail(400, BAD_REQUEST_ERROR);
  }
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
function failFromClaude(feature: ClaudeFeature, status: number, detail: string): Response {
  const { type, code } = readClaudeError(detail);
  const { content } = feature;
  // A monthly spend cap is a 429 too, but waiting a moment doesn't lift it.
  if (status === 402 || type === "billing_error" || code === "enforced_spend_limit_reached") {
    return fail(502, feature.billing ?? BILLING_ERROR);
  }
  if (status === 429) return fail(429, QUOTA_ERROR);
  if (status === 413 && content) return fail(413, content.tooLarge);
  // The API gave up on the request: usually a 504, sometimes a 500.
  if (status === 504 || type === "timeout_error") return fail(504, feature.timeout);
  // 529 is "overloaded".
  if (status >= 500) return fail(503, OVERLOADED_ERROR);
  // What the user sent, or a model that doesn't take this request. A spend limit set on the
  // account and an account without balance are a 400 as well: the message names them too.
  if (status === 400 || status === 413) return fail(content ? 422 : 502, content?.rejected ?? REQUEST_REJECTED_ERROR);
  // 401, 403 and 404: a wrong key, one without access, an unknown model.
  return fail(502, feature.badConfig);
}

/** Claude's answer to the request `build` makes for the model in use: the JSON it came in
 *  (null when it isn't JSON) and that model, or the error answer. */
export async function askClaude(
  request: Request,
  feature: ClaudeFeature,
  build: (model: string) => object
): Promise<{ answer: unknown; model: string } | Response> {
  const { tag, timeoutMs } = feature;
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    console.error(`${tag} ANTHROPIC_API_KEY is not set`);
    return fail(503, feature.noKey);
  }
  // E.g. pasted with a line break: fetch would reject it with an error that quotes the whole key.
  if (/[^\x21-\x7E]/.test(apiKey)) {
    console.error(`${tag} ANTHROPIC_API_KEY has characters that can't be part of a key`);
    return fail(502, feature.badConfig);
  }
  const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_CLAUDE_MODEL;

  try {
    const response = await fetch(CLAUDE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": CLAUDE_API_VERSION,
      },
      body: JSON.stringify(build(model)),
      // Also stops when the user leaves or closes the window. Covers reading the body too.
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error(
        `${tag} Claude (${model}) answered HTTP ${response.status}:`,
        detail.replaceAll(apiKey, "[key]").slice(0, 500)
      );
      return failFromClaude(feature, response.status, detail);
    }
    const text = await response.text();
    try {
      return { answer: JSON.parse(text), model };
    } catch {
      return { answer: null, model };
    }
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      console.error(`${tag} Claude (${model}) didn't answer in ${timeoutMs} ms`);
      return fail(504, feature.timeout);
    }
    if (!request.signal.aborted) console.error(`${tag} The request to Claude failed:`, err);
    return fail(502, NETWORK_ERROR);
  }
}
