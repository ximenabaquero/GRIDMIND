import { readReviewAnswer } from "@/app/features/boss/weekReview/reviewAnswer";
import { MAX_REVIEW_BODY_LENGTH, parseReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";
import type { WeekReviewPayload } from "@/app/features/boss/weekReview/reviewPayload";
import { REVIEW_MAX_TOKENS, buildReviewRequest } from "@/app/features/boss/weekReview/reviewPrompt";
import {
  TRUNCATED_ANSWER_ERROR,
  UNREADABLE_ANSWER_ERROR,
  askClaude,
  fail,
  readJsonBody,
  rejectCaller,
} from "@/app/lib/server/claude";
import type { ClaudeFeature } from "@/app/lib/server/claude";

// The boss's weekly report: asks Claude for four short lines about a finished week
// (what went well, what slipped, one adjustment, a line of the boss). It runs on the
// server because the API key must never reach the browser, and only for signed-in
// users because every call is billed to that key. The browser only calls it from the
// user's own click, once per week, and keeps the answer.
//
// Only track names and numbers arrive here: no task text (see reviewPayload.ts).
//
// Every failure answers { error } with a short message for the user; the details
// only go to the server log, without the token or the key.
//
// Who may call it, the call to Claude and the reading of its errors: app/lib/server/claude.ts.

/** Seconds the host lets this function run: more than the time Claude is given, so
 *  that a slow answer ends in our message and not in the host's error page. */
export const maxDuration = 30;

const CLAUDE: ClaudeFeature = {
  tag: "[week-review]",
  timeoutMs: 20_000,
  noKey: "El resumen semanal aún no está configurado: falta la clave de Anthropic en el servidor.",
  badConfig: "El resumen semanal no está bien configurado en el servidor: revisa la clave y el modelo de Anthropic.",
  timeout: "Claude tardó demasiado en preparar tu resumen. Inténtalo de nuevo.",
};
const BLOCKED_ERROR = "Claude no quiso resumir esta semana.";

/** Reads and validates the body, or returns the error answer. */
async function readPayload(request: Request): Promise<WeekReviewPayload | Response> {
  const body = await readJsonBody(request, CLAUDE, MAX_REVIEW_BODY_LENGTH);
  if (body instanceof Response) return body;
  const result = parseReviewPayload(body.json);
  return result.ok ? result.payload : fail(result.status, result.error);
}

export async function POST(request: Request): Promise<Response> {
  const rejection = await rejectCaller(request, CLAUDE);
  if (rejection) return rejection;

  const payload = await readPayload(request);
  if (payload instanceof Response) return payload;

  const reply = await askClaude(request, CLAUDE, (model) => buildReviewRequest(payload, model));
  if (reply instanceof Response) return reply;
  const { answer, model } = reply;

  const result = readReviewAnswer(answer);
  if (result.kind === "review") return Response.json(result.result);

  console.error(
    `[week-review] No report in the answer of ${model} (limit ${REVIEW_MAX_TOKENS} tokens): ${result.kind}`,
    "reason" in result ? result.reason : ""
  );
  if (result.kind === "blocked") return fail(422, BLOCKED_ERROR);
  if (result.kind === "truncated") return fail(502, TRUNCATED_ANSWER_ERROR);
  return fail(502, UNREADABLE_ANSWER_ERROR);
}
