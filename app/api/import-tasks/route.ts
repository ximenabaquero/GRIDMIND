import { MAX_IMPORT_BODY_LENGTH, parseImportPayload } from "@/app/features/scanner/importPayload";
import type { ImportPayload } from "@/app/features/scanner/importPayload";
import { buildImportRequest, resolveImportTasks } from "@/app/features/scanner/importPrompt";
import { readModelAnswer } from "@/app/features/scanner/scannedTasks";
import { UNREADABLE_ANSWER_ERROR, askClaude, fail, readJsonBody, rejectCaller } from "@/app/lib/server/claude";
import type { ClaudeFeature } from "@/app/lib/server/claude";

// Extracts the tasks of a meeting's notes (the text of a Word document, of a
// text file, or pasted) with Claude. It runs on the server because the API key
// must never reach the browser, and only for signed-in users because every call
// is billed to that key. The browser only calls it from the user's own click on
// «Extraer tareas», never on its own.
//
// It receives text, never a file: the scanner reads the document in the browser.
// Its answer is the photo scanner's: { tasks: [{ text, trackId, date, done }] }.
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token, the key or the document.
//
// Who may call it, the call to Claude and the reading of its errors: app/lib/server/claude.ts.

/** Seconds the host lets this function run: more than the time Claude is given, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 60;

const CLAUDE: ClaudeFeature = {
  tag: "[import-tasks]",
  timeoutMs: 40_000,
  noKey: "El importador aún no está configurado: falta la clave de Anthropic en el servidor.",
  badConfig: "El importador no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.",
  timeout: "Claude tardó demasiado en leer el documento. Inténtalo de nuevo.",
  content: { tooLarge: "El texto es demasiado largo. Envía solo una parte del documento." },
};
const BLOCKED_ERROR = "Claude no quiso leer este documento. Prueba con otro texto.";
const TRUNCATED_ERROR =
  "Salieron demasiadas tareas para una sola lectura. Envía el documento por partes o filtra por un nombre.";

/** Reads and validates the body, or returns the error answer. */
async function readPayload(request: Request): Promise<ImportPayload | Response> {
  const body = await readJsonBody(request, CLAUDE, MAX_IMPORT_BODY_LENGTH);
  if (body instanceof Response) return body;
  const result = parseImportPayload(body.json);
  return result.ok ? result.payload : fail(result.status, result.error);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectCaller(request, CLAUDE);
  if (rejection) return rejection;

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;

  const reply = await askClaude(request, CLAUDE, (model) => buildImportRequest(payload, model));
  if (reply instanceof Response) return reply;
  const { answer, model } = reply;

  const result = readModelAnswer(answer);
  if (result.kind === "tasks") return Response.json({ tasks: resolveImportTasks(result.tasks, payload) });

  console.error(`[import-tasks] No tasks in the answer of ${model}: ${result.kind}`, "reason" in result ? result.reason : "");
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(422, TRUNCATED_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
