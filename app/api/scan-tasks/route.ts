import { MAX_BODY_LENGTH, parseScanPayload } from "@/app/features/scanner/scanPayload";
import type { ScanPayload } from "@/app/features/scanner/scanPayload";
import { buildClaudeRequest } from "@/app/features/scanner/scanPrompt";
import { readModelAnswer, sanitizeTasks } from "@/app/features/scanner/scannedTasks";
import { UNREADABLE_ANSWER_ERROR, askClaude, fail, readJsonBody, rejectCaller } from "@/app/lib/server/claude";
import type { ClaudeFeature } from "@/app/lib/server/claude";

// Reads the tasks in a photo with Claude. It runs on the server because the
// API key must never reach the browser, and only for signed-in users because
// every call is billed to that key.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token, the key or the image.
//
// Who may call it, the call to Claude and the reading of its errors: app/lib/server/claude.ts.

/** Seconds the host lets this function run: more than the time Claude is given, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 60;

const CLAUDE: ClaudeFeature = {
  tag: "[scan-tasks]",
  timeoutMs: 45_000,
  noKey: "El escáner aún no está configurado: falta la clave de Anthropic en el servidor.",
  badConfig: "El escáner no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.",
  timeout: "Claude tardó demasiado en leer la nota. Inténtalo de nuevo.",
  billing:
    "La cuenta de Anthropic del escáner no tiene saldo o llegó a su límite de gasto. Revísala en la consola de Anthropic.",
  content: {
    tooLarge: "La imagen es demasiado grande. Prueba con una más pequeña.",
    // Usually the picture, but a spend limit set on the account is a 400 as well: it names both.
    rejected: "Claude no aceptó esta foto. Prueba con otra; si pasa con todas, revisa el saldo y el modelo de Anthropic.",
  },
};
const BLOCKED_ERROR = "Claude no quiso leer esta imagen. Prueba con otra foto.";
const TRUNCATED_ERROR = "La nota tiene demasiado texto para una sola lectura. Prueba con una foto de una parte.";

/** Reads and validates the body, or returns the error answer. */
async function readPayload(request: Request): Promise<ScanPayload | Response> {
  const body = await readJsonBody(request, CLAUDE, MAX_BODY_LENGTH);
  if (body instanceof Response) return body;
  const result = parseScanPayload(body.json);
  return result.ok ? result.payload : fail(result.status, result.error);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectCaller(request, CLAUDE);
  if (rejection) return rejection;

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;

  const reply = await askClaude(request, CLAUDE, (model) => buildClaudeRequest(payload, model));
  if (reply instanceof Response) return reply;
  const { answer, model } = reply;

  const result = readModelAnswer(answer);
  if (result.kind === "tasks") return Response.json({ tasks: sanitizeTasks(result.tasks, payload) });

  console.error(`[scan-tasks] No tasks in the answer of ${model}: ${result.kind}`, "reason" in result ? result.reason : "");
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(422, TRUNCATED_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
