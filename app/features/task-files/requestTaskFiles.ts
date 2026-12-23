import { getAccessToken, NO_SESSION_ERROR } from "@/app/db/queries/_auth";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { filesOf } from "@/app/lib/taskFiles";
import type { TaskFile } from "@/app/lib/types";

// What the browser asks app/api/task-files for, and the upload itself, which goes straight
// from the browser to the S3 bucket with the link that route signs.

/** An error whose message is already written for the user. */
export class TaskFilesError extends Error {
  name = "TaskFilesError";
}

const ASK_TIMEOUT_MS = 20_000;
/** A 15 MB file on a slow connection. */
const UPLOAD_TIMEOUT_MS = 180_000;

const SESSION_ERROR = "No se pudo comprobar tu sesión. Revisa tu conexión e inténtalo de nuevo.";
const NETWORK_ERROR = "No se pudo contactar al servidor. Revisa tu conexión e inténtalo de nuevo.";
const UNKNOWN_ERROR = "Algo falló con el archivo. Inténtalo de nuevo.";
// A bucket that doesn't let this page send to it (no CORS rule) fails as a lost connection
// does: the browser tells them apart to nobody.
export const UPLOAD_ERROR =
  "No se pudo subir el archivo. Revisa tu conexión; si está bien, falta permitir esta página en el bucket (CORS).";
export const UPLOAD_REFUSED_ERROR =
  "El almacenamiento no aceptó el archivo. Revisa la configuración del bucket (CORS y permisos).";

async function readAccessToken(): Promise<string> {
  try {
    return await getAccessToken();
  } catch (err) {
    console.error("[taskFiles] Failed to read the session:", err);
    throw new TaskFilesError(err instanceof Error && err.message === NO_SESSION_ERROR ? NO_SESSION_ERROR : SESSION_ERROR);
  }
}

/** A signal that stops a request that takes more than `ms`, and how to put the clock away.
 *  (AbortSignal.timeout does the same, but not every phone's browser has it yet.) */
function timeLimit(ms: number): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/** Sends `payload` to the route and answers its JSON. Rejects with a TaskFilesError. */
async function ask(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const token = await readAccessToken();
  let response: Response;
  let body: unknown;
  const limit = timeLimit(ASK_TIMEOUT_MS);
  try {
    response = await fetch("/api/task-files", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: limit.signal,
    });
    // The host may answer an error page of its own instead of our JSON.
    const text = await response.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  } catch (err) {
    console.error("[taskFiles] The request failed:", err);
    throw new TaskFilesError(NETWORK_ERROR);
  } finally {
    limit.done();
  }
  if (response.ok && isRecord(body)) return body;
  if (!response.ok && isRecord(body) && typeof body.error === "string") throw new TaskFilesError(body.error);
  console.error(`[taskFiles] Unexpected answer (HTTP ${response.status})`);
  throw new TaskFilesError(UNKNOWN_ERROR);
}

/** The address of a bucket as the server writes it: at AWS S3, "<bucket>.s3.<region>.amazonaws.com";
 *  at Cloudflare R2, "<bucket>.<account id>.r2.cloudflarestorage.com" (with "eu." and the like
 *  before "r2" for a bucket kept in one jurisdiction). */
const BUCKET_HOSTS = [
  /^[a-z0-9-]+\.s3\.[a-z0-9-]+\.amazonaws\.com$/,
  /^[a-z0-9-]+\.[a-f0-9]{32}(\.[a-z]{2,10})?\.r2\.cloudflarestorage\.com$/,
];

/** A link to a bucket: nothing else is ever opened or sent a file. */
function isStorageLink(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const link = new URL(value);
    return link.protocol === "https:" && BUCKET_HOSTS.some((host) => host.test(link.hostname));
  } catch {
    return false;
  }
}

export interface UploadTicket {
  /** The file as the task will keep it. */
  file: TaskFile;
  url: string;
  headers: Record<string, string>;
}

/** Asks where to send a file called `name` of `size` bytes. */
export async function requestUpload(name: string, size: number): Promise<UploadTicket> {
  const body = await ask({ action: "upload", name, size });
  const [file] = filesOf({ files: [body.file] });
  const upload = body.upload;
  if (file && isRecord(upload) && isStorageLink(upload.url) && isRecord(upload.headers)) {
    const headers: Record<string, string> = {};
    for (const [header, value] of Object.entries(upload.headers)) if (typeof value === "string") headers[header] = value;
    return { file, url: upload.url, headers };
  }
  console.error("[taskFiles] The answer to an upload wasn't one");
  throw new TaskFilesError(UNKNOWN_ERROR);
}

/** Sends the file to the bucket. Rejects with a TaskFilesError. */
export async function sendToStorage(ticket: UploadTicket, content: Blob): Promise<void> {
  let response: Response;
  const limit = timeLimit(UPLOAD_TIMEOUT_MS);
  try {
    response = await fetch(ticket.url, {
      method: "PUT",
      headers: ticket.headers,
      body: content,
      signal: limit.signal,
    });
  } catch (err) {
    // Without the link: its signature is in it.
    console.error("[taskFiles] The upload failed:", err instanceof Error ? err.name : "error");
    throw new TaskFilesError(UPLOAD_ERROR);
  } finally {
    limit.done();
  }
  if (response.ok) return;
  console.error(`[taskFiles] The storage refused the upload (HTTP ${response.status})`);
  throw new TaskFilesError(UPLOAD_REFUSED_ERROR);
}

/** A link to read `file`, good for a few minutes. With `download`, one that saves it
 *  instead of showing it, whatever kind of file it is. */
export async function requestOpen(file: Pick<TaskFile, "key" | "name">, download = false): Promise<string> {
  const body = await ask({ action: "open", key: file.key, name: file.name, ...(download ? { download: true } : {}) });
  if (isStorageLink(body.url)) return body.url;
  console.error("[taskFiles] The answer to an open wasn't a link");
  throw new TaskFilesError(UNKNOWN_ERROR);
}

/** Deletes the file from the bucket. */
export async function requestDelete(key: string): Promise<void> {
  await ask({ action: "delete", key });
}
