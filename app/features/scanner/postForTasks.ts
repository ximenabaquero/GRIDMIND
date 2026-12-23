import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { ScanError } from "./scanError";
import { isRecord } from "./scanPayload";
import type { ScanTrack } from "./scanPayload";
import { sanitizeTasks } from "./scannedTasks";
import type { ScannedTask } from "./scannedTasks";

// The request both sources of the scanner make: a photo to app/api/scan-tasks,
// a document's text to app/api/import-tasks. Both answer { tasks } or { error }.

/** Longer than the server's own limit (maxDuration in the routes): only a stalled connection gets here. */
const TIMEOUT_MS = 75_000;

const SESSION_ERROR = "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.";

/** What the user reads when the request itself fails; the server's own errors arrive written. */
export interface RequestTexts {
  /** The name the console lines carry. */
  label: string;
  network: string;
  timeout: string;
  tooLarge: string;
  unknown: string;
}

async function readAccessToken(label: string): Promise<string> {
  try {
    return await getAccessToken();
  } catch (err) {
    console.error(`[${label}] Failed to read the session:`, err);
    throw new ScanError(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : SESSION_ERROR);
  }
}

/** Posts `buildPayload()` to `url` with the session's token and returns the
 *  tasks of the answer. Rejects with a ScanError, or with the abort when
 *  `signal` is aborted. The payload is built after the session is read. */
export async function postForTasks<P extends { tracks: ScanTrack[]; todayLocal: string }>(
  url: string,
  buildPayload: () => P,
  signal: AbortSignal,
  texts: RequestTexts
): Promise<ScannedTask[]> {
  const token = await readAccessToken(texts.label);
  const payload = buildPayload();

  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort);
  const timer = setTimeout(abort, TIMEOUT_MS);

  let response: Response;
  let body: unknown;
  try {
    response = await fetch(url, {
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
    if (signal.aborted) throw err;
    console.error(`[${texts.label}] The request failed:`, err);
    throw new ScanError(request.signal.aborted ? texts.timeout : texts.network);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }

  if (response.ok && isRecord(body) && Array.isArray(body.tasks)) {
    // Checked on the server already; here it also gives the answer its type.
    return sanitizeTasks(body.tasks, { tracks: payload.tracks, todayLocal: payload.todayLocal });
  }
  if (!response.ok && isRecord(body) && typeof body.error === "string") throw new ScanError(body.error);
  console.error(`[${texts.label}] Unexpected answer (HTTP ${response.status})`);
  throw new ScanError(response.status === 413 ? texts.tooLarge : texts.unknown);
}
