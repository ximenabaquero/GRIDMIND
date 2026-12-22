import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { DAY_NAMES } from "@/app/features/calendar/dateLabels";
import { getTodayLocal } from "@/app/lib/today";
import type { CompressedImage } from "./compressImage";
import { ScanError } from "./scanError";
import { isRecord } from "./scanPayload";
import type { ScanPayload, ScanTrack } from "./scanPayload";
import { sanitizeTasks } from "./scannedTasks";
import type { ScannedTask } from "./scannedTasks";

/** Longer than the server's own limit (maxDuration in the route): only a stalled connection gets here. */
const TIMEOUT_MS = 75_000;

const SESSION_ERROR = "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo enviar la foto. Revisa tu conexión e inténtalo de nuevo.";
const TIMEOUT_ERROR = "La lectura está tardando demasiado. Revisa tu conexión e inténtalo de nuevo.";
const TOO_LARGE_ERROR = "La imagen es demasiado grande. Prueba con una más pequeña.";
const UNKNOWN_ERROR = "No se pudo leer la nota. Inténtalo de nuevo.";

async function readAccessToken(): Promise<string> {
  try {
    return await getAccessToken();
  } catch (err) {
    console.error("[requestScan] Failed to read the session:", err);
    throw new ScanError(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : SESSION_ERROR);
  }
}

/** Sends the picture to app/api/scan-tasks and returns the tasks found in it.
 *  Rejects with a ScanError, or with the abort when `signal` is aborted. */
export async function requestScan(
  image: CompressedImage,
  tracks: ScanTrack[],
  signal: AbortSignal
): Promise<ScannedTask[]> {
  const token = await readAccessToken();
  const today = getTodayLocal();
  const payload: ScanPayload = {
    imageBase64: image.base64,
    mimeType: image.mimeType,
    tracks,
    todayLocal: today.dateKey,
    weekdayLocal: DAY_NAMES[today.dayIndex],
  };

  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort);
  const timer = setTimeout(abort, TIMEOUT_MS);

  let response: Response;
  let body: unknown;
  try {
    response = await fetch("/api/scan-tasks", {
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
    console.error("[requestScan] The request failed:", err);
    throw new ScanError(request.signal.aborted ? TIMEOUT_ERROR : NETWORK_ERROR);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }

  if (response.ok && isRecord(body) && Array.isArray(body.tasks)) {
    // Checked on the server already; here it also gives the answer its type.
    return sanitizeTasks(body.tasks, { tracks, todayLocal: payload.todayLocal });
  }
  if (!response.ok && isRecord(body) && typeof body.error === "string") throw new ScanError(body.error);
  console.error(`[requestScan] Unexpected answer (HTTP ${response.status})`);
  throw new ScanError(response.status === 413 ? TOO_LARGE_ERROR : UNKNOWN_ERROR);
}
