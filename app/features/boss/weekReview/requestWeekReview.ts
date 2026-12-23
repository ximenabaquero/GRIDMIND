import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { sanitizeReview } from "./reviewAnswer";
import type { WeekReview, WeekReviewPayload } from "./reviewPayload";

/** An error whose message is already written for the user. */
export class WeekReviewError extends Error {
  name = "WeekReviewError";
}

/** Longer than the server's own limit (maxDuration in the route): only a stalled connection gets here. */
const TIMEOUT_MS = 40_000;

const SESSION_ERROR = "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo pedir el informe. Revisa tu conexión e inténtalo de nuevo.";
const TIMEOUT_ERROR = "El informe está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.";
const UNKNOWN_ERROR = "No se pudo preparar el informe. Inténtalo de nuevo.";

async function readAccessToken(): Promise<string> {
  try {
    return await getAccessToken();
  } catch (err) {
    console.error("[requestWeekReview] Failed to read the session:", err);
    throw new WeekReviewError(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : SESSION_ERROR);
  }
}

/** Asks app/api/week-review, which asks Claude, for the boss's report of a finished week.
 *  Each call is billed: only ever call it from the user's own click.
 *  Rejects with a WeekReviewError. */
export async function requestWeekReview(payload: WeekReviewPayload): Promise<WeekReview> {
  const token = await readAccessToken();
  const request = new AbortController();
  const timer = setTimeout(() => request.abort(), TIMEOUT_MS);

  let response: Response;
  let body: unknown;
  try {
    response = await fetch("/api/week-review", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: request.signal,
    });
    // The host may answer an error page of its own instead of our JSON.
    const text = await response.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  } catch (err) {
    console.error("[requestWeekReview] The request failed:", err);
    throw new WeekReviewError(request.signal.aborted ? TIMEOUT_ERROR : NETWORK_ERROR);
  } finally {
    clearTimeout(timer);
  }

  if (response.ok) {
    // Checked on the server already; here it also gives the answer its type.
    const review = sanitizeReview(body);
    if (review) return review;
  }
  if (!response.ok && isRecord(body) && typeof body.error === "string") throw new WeekReviewError(body.error);
  console.error(`[requestWeekReview] Unexpected answer (HTTP ${response.status})`);
  throw new WeekReviewError(UNKNOWN_ERROR);
}
