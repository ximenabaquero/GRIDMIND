import { randomUUID } from "node:crypto";
import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { isRecord } from "@/app/features/scanner/scanPayload";
import { readS3Config, signedLink } from "@/app/lib/server/s3";
import type { S3Config } from "@/app/lib/server/s3";
import { checkFile, cleanName, extensionOf, isUserId, keyFor, ownsKey, showsInline, typeOfName } from "@/app/lib/taskFiles";
import type { TaskFile } from "@/app/lib/types";

// The files attached to tasks live in a private bucket, at Cloudflare R2 or at AWS S3 (both
// speak S3's protocol). The bucket's key stays on the
// server: this route only hands the browser a signed link that works for one file, one
// action and a few minutes, and only to the signed-in user, for files under that user's
// own folder ("u/<user id>/…"). The file itself never passes through this server.
//
//   { action: "upload", name, size }  →  { file, upload: { url, headers } }
//   { action: "open", key, name?, download? }  →  { url }
//   { action: "delete", key }         →  { ok: true }
//
// Every failure answers { error } with a short message for the user; the details only go
// to the server log, without the token, the key or any signed link.

export const maxDuration = 15;
const MAX_BODY_LENGTH = 2_000;
/** Seconds a link to upload works for: the time to start the upload, not to finish it. */
const UPLOAD_SECONDS = 300;
const OPEN_SECONDS = 300;
const DELETE_SECONDS = 60;
const DELETE_TIMEOUT_MS = 8_000;

const NO_SESSION_ERROR = "Tu sesión no es válida. Vuelve a iniciar sesión.";
const SESSION_CHECK_ERROR = "No se pudo comprobar tu sesión. Inténtalo de nuevo.";
const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const NO_STORAGE_ERROR = "Los archivos aún no están configurados: falta conectar el bucket en el servidor.";
const BAD_STORAGE_ERROR = "Los archivos no están bien configurados en el servidor: revisa el bucket, su dirección o región y sus claves.";
const NO_ACCOUNTS_ERROR =
  "Los archivos aún no están configurados: falta decir en el servidor qué cuentas pueden guardarlos (S3_ALLOWED_EMAILS).";
const NOT_ALLOWED_ERROR = "Tu cuenta no tiene permiso para guardar archivos aquí.";
const NOT_YOURS_ERROR = "Ese archivo no es de tu cuenta.";
const DELETE_ERROR = "No se pudo borrar el archivo del almacenamiento. Inténtalo de nuevo.";

// An answer may carry a signed link: nothing between the server and the browser keeps it.
const NO_STORE = { "Cache-Control": "no-store" };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

function answer(body: object): Response {
  return Response.json(body, { headers: NO_STORE });
}

interface Caller {
  id: string;
  /** In lower case; null when the account has none that was confirmed. */
  email: string | null;
}

/** The signed-in user who sent the request, or the error answer. */
async function readCaller(request: Request): Promise<Caller | Response> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return fail(401, NO_SESSION_ERROR);
  try {
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (data.user) {
      // The id becomes a folder of the bucket: nothing but a plain id may get there.
      if (!isUserId(data.user.id)) {
        console.error("[task-files] The user's id doesn't look like one");
        return fail(401, NO_SESSION_ERROR);
      }
      const confirmed = data.user.email_confirmed_at ? data.user.email : undefined;
      return { id: data.user.id, email: confirmed?.trim().toLowerCase() || null };
    }
    // Supabase couldn't be reached, or failed: the session may well be valid, so signing in again wouldn't help.
    const status = error?.status ?? 0;
    if (isAuthRetryableFetchError(error) || status === 429 || status >= 500) {
      console.error("[task-files] Supabase didn't answer the session check:", error?.message);
      return fail(503, SESSION_CHECK_ERROR);
    }
    return fail(401, NO_SESSION_ERROR);
  } catch (err) {
    console.error("[task-files] The session check failed:", err);
    return fail(503, SESSION_CHECK_ERROR);
  }
}

/** The accounts that may keep files here: the emails in S3_ALLOWED_EMAILS, separated by
 *  commas, or "*" for every account. Nobody while it is empty: anyone with a Google account
 *  can sign in to the app, and the bucket is paid by whoever runs it. */
function allowedAccounts(): string[] {
  return (process.env.S3_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

function mayStore(allowed: string[], caller: Caller): boolean {
  return allowed.includes("*") || (caller.email !== null && allowed.includes(caller.email));
}

async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  // Without reading it when the header already says it is too large.
  if (Number(request.headers.get("content-length")) > MAX_BODY_LENGTH) return fail(413, BAD_REQUEST_ERROR);
  let text: string;
  try {
    text = await request.text();
  } catch {
    return fail(400, BAD_REQUEST_ERROR);
  }
  if (text.length > MAX_BODY_LENGTH) return fail(413, BAD_REQUEST_ERROR);
  try {
    const body: unknown = JSON.parse(text);
    return isRecord(body) ? body : fail(400, BAD_REQUEST_ERROR);
  } catch {
    return fail(400, BAD_REQUEST_ERROR);
  }
}

function upload(config: S3Config, caller: Caller, body: Record<string, unknown>): Response {
  if (typeof body.name !== "string" || typeof body.size !== "number" || !Number.isInteger(body.size)) {
    return fail(400, BAD_REQUEST_ERROR);
  }
  const name = cleanName(body.name);
  const problem = checkFile({ name, size: body.size });
  if (problem) return fail(400, problem);
  const type = typeOfName(name)!;
  const id = randomUUID();
  const file: TaskFile = { id, name, size: body.size, type, key: keyFor(caller.id, id, name), at: Date.now() };
  // What the bucket keeps with the file and answers when it is opened: its type, and whether
  // a browser shows it or saves it, under its name.
  const kept = { "Content-Type": servedAs(type), "Content-Disposition": dispositionOf(showsInline(type), name) };
  // Those and the size are part of the signature: the bucket refuses any other.
  const url = signedLink(config, {
    method: "PUT",
    key: file.key,
    expires: UPLOAD_SECONDS,
    headers: { ...kept, "content-length": String(file.size) },
  });
  return answer({ file, upload: { url, headers: kept } });
}

/** A text says how it is written, so that its accents are read right. */
function servedAs(type: string): string {
  return type.startsWith("text/") ? `${type}; charset=utf-8` : type;
}

/** The name a file is saved or shown with: a plain one for old browsers, the real one for the rest. */
function dispositionOf(inline: boolean, name: string): string {
  const plain = Array.from(name)
    .map((char) => (/[\x20-\x7e]/.test(char) && char !== '"' && char !== "\\" ? char : "_"))
    .join("")
    // One space at a time: a header with two in a row isn't signed the same everywhere.
    .replace(/ {2,}/g, " ");
  const full = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${plain}"; filename*=UTF-8''${full}`;
}

function open(config: S3Config, caller: Caller, body: Record<string, unknown>): Response {
  if (!ownsKey(caller.id, body.key)) return fail(403, NOT_YOURS_ERROR);
  const key = body.key;
  const stored = key.slice(key.lastIndexOf("/") + 1);
  // The type comes from the key, never from the request: a file is always served as what it was stored as.
  const type = typeOfName(stored) ?? "application/octet-stream";
  // The name the user reads, while it is the same kind of file: a link never saves a file
  // under another extension (an .exe, a web page) than the one it was stored with.
  const asked = typeof body.name === "string" ? cleanName(body.name) : "";
  const name = asked && extensionOf(asked) === extensionOf(stored) ? asked : stored;
  // At R2 the file is answered as it was kept when it was sent (its type, shown or saved, its
  // name): R2 doesn't document the parameters that change that for one link, so none is sent.
  const query = config.endpoint
    ? undefined
    : {
        // Shown only when it is a kind a browser shows safely, and nobody asked to download it.
        "response-content-disposition": dispositionOf(showsInline(type) && body.download !== true, name),
        "response-content-type": servedAs(type),
      };
  const url = signedLink(config, { method: "GET", key, expires: OPEN_SECONDS, query });
  return answer({ url });
}

async function remove(config: S3Config, caller: Caller, body: Record<string, unknown>): Promise<Response> {
  if (!ownsKey(caller.id, body.key)) return fail(403, NOT_YOURS_ERROR);
  const url = signedLink(config, { method: "DELETE", key: body.key, expires: DELETE_SECONDS });
  try {
    // The link is never sent on to wherever the storage may point (a bucket of another region).
    const reply = await fetch(url, { method: "DELETE", redirect: "manual", signal: AbortSignal.timeout(DELETE_TIMEOUT_MS) });
    // The answer is 204 whether or not the file was there. A 404 is something else: there is no such bucket.
    if (reply.ok) return answer({ ok: true });
    const code = /<Code>([^<]{1,60})<\/Code>/.exec(await reply.text().catch(() => ""))?.[1];
    console.error(`[task-files] The storage refused the delete (HTTP ${reply.status}${code ? `, ${code}` : ""})`);
  } catch (err) {
    // Without the link: its signature is in it.
    console.error("[task-files] The storage didn't answer the delete:", err instanceof Error ? err.name : "error");
  }
  return fail(502, DELETE_ERROR);
}

export async function POST(request: Request): Promise<Response> {
  const caller = await readCaller(request);
  if (caller instanceof Response) return caller;

  const storage = readS3Config();
  if (!storage.ok) {
    if (storage.reason === "invalid") {
      console.error("[task-files] An S3_ variable is not valid: the bucket's name, its region or R2 address, or a key with a space in it");
    }
    return fail(503, storage.reason === "missing" ? NO_STORAGE_ERROR : BAD_STORAGE_ERROR);
  }
  const allowed = allowedAccounts();
  if (allowed.length === 0) return fail(503, NO_ACCOUNTS_ERROR);
  if (!mayStore(allowed, caller)) return fail(403, NOT_ALLOWED_ERROR);

  const body = await readBody(request);
  if (body instanceof Response) return body;

  if (body.action === "upload") return upload(storage.config, caller, body);
  if (body.action === "open") return open(storage.config, caller, body);
  if (body.action === "delete") return remove(storage.config, caller, body);
  return fail(400, BAD_REQUEST_ERROR);
}
