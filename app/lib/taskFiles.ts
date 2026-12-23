import type { Item, TaskFile } from "./types";

// The files attached to a task: what can be attached, how each is named in the S3 bucket,
// and how the list travels inside the task. The file itself never goes through Supabase:
// a task only keeps where it is (see app/api/task-files/route.ts).

/** The largest file that can be attached. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_FILES_PER_TASK = 8;
/** The longest name kept for a file, as the user reads it. */
export const MAX_NAME_LENGTH = 120;
/** The longest extension a file is stored with ("docx", "jpeg"). */
const MAX_EXTENSION_LENGTH = 5;
const PLAIN_EXTENSION = new RegExp(`^[a-z0-9]{1,${MAX_EXTENSION_LENGTH}}$`);

/** What can be attached: each extension, and the type it is stored and served as. The type
 *  comes from the name, never from what the browser says the file is. */
export const FILE_TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
};
/** For the `accept` of the file field. */
export const FILE_ACCEPT = Object.keys(FILE_TYPES)
  .map((extension) => `.${extension}`)
  .join(",");
/** The types a browser shows by itself; the rest are downloaded. */
const SHOWN_INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "text/plain"]);

export const EMPTY_FILE_ERROR = "Ese archivo está vacío.";
export const TOO_BIG_ERROR = "Ese archivo pesa más de 15 MB.";
export const TYPE_ERROR =
  "Ese tipo de archivo no se puede adjuntar. Sirven PDF, imágenes, Word, Excel, PowerPoint, texto y ZIP.";
export const TOO_MANY_ERROR = `Una tarea admite hasta ${MAX_FILES_PER_TASK} archivos.`;

/** The extension of `name`, in lower case and without its dot; "" when it has none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : "";
}

/** The type a file called `name` is stored as, or null when it can't be attached. */
export function typeOfName(name: string): string | null {
  const extension = extensionOf(name);
  return Object.hasOwn(FILE_TYPES, extension) ? FILE_TYPES[extension] : null;
}

export function showsInline(type: string): boolean {
  return SHOWN_INLINE.has(type);
}

/** `name` as it is kept and shown: without folders or control characters, and not too long
 *  (the extension stays). */
export function cleanName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? "";
  // Control characters out: a name ends up in a header when the file is opened. Half a
  // character too (what is left of an emoji cut in two): it can't be saved nor sent.
  const clean = Array.from(last)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code > 31 && code !== 127 && !(char.length === 1 && code >= 0xd800 && code <= 0xdfff);
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  // Counted and cut by whole characters, so an emoji is never left in halves.
  const chars = Array.from(clean);
  if (chars.length <= MAX_NAME_LENGTH) return clean || "archivo";
  const extension = extensionOf(clean);
  // What follows the last dot of a long sentence isn't an extension: it is cut with the rest.
  if (!extension || extension.length > MAX_EXTENSION_LENGTH) return chars.slice(0, MAX_NAME_LENGTH).join("").trimEnd();
  return `${chars.slice(0, MAX_NAME_LENGTH - extension.length - 1).join("").trimEnd()}.${extension}`;
}

/** Why a file can't be attached, in words for the user; null when it can. */
export function checkFile(file: { name: string; size: number }): string | null {
  if (typeOfName(file.name) === null) return TYPE_ERROR;
  if (!Number.isFinite(file.size) || file.size <= 0) return EMPTY_FILE_ERROR;
  if (file.size > MAX_FILE_BYTES) return TOO_BIG_ERROR;
  return null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const USER_ID = new RegExp(`^${UUID}$`);
// Exactly what keyFor writes: a plain name, one dot and a short extension. Never "." or "..".
const KEY = new RegExp(`^u/${UUID}/${UUID}/[A-Za-z0-9_-]{1,80}\\.[a-z0-9]{1,${MAX_EXTENSION_LENGTH}}$`);

export function isUserId(value: unknown): value is string {
  return typeof value === "string" && USER_ID.test(value);
}

/** Where a file goes in the bucket: under its owner, then under an id of its own, so two
 *  files with the same name never meet. Only letters, digits, ".", "_" and "-": the name as
 *  the user reads it stays in the task. */
export function keyFor(userId: string, fileId: string, name: string): string {
  // An extension that isn't a plain one stays in the name, where it is cleaned with the rest.
  const extension = PLAIN_EXTENSION.test(extensionOf(name)) ? extensionOf(name) : "";
  const stem = (extension ? name.slice(0, name.length - extension.length - 1) : name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
  return `u/${userId}/${fileId}/${stem || "archivo"}${extension ? `.${extension}` : ""}`;
}

/** Whether `key` is a file of `userId`: the only ones a user may open or delete. */
export function ownsKey(userId: string, key: unknown): key is string {
  return isUserId(userId) && typeof key === "string" && KEY.test(key) && key.startsWith(`u/${userId}/`);
}

function isTaskFile(value: unknown): value is TaskFile {
  if (typeof value !== "object" || value === null) return false;
  const file = value as Record<string, unknown>;
  return (
    typeof file.id === "string" &&
    file.id.length > 0 &&
    file.id.length <= 64 &&
    typeof file.name === "string" &&
    file.name.length > 0 &&
    file.name.length <= MAX_NAME_LENGTH * 2 &&
    typeof file.size === "number" &&
    Number.isFinite(file.size) &&
    file.size >= 0 &&
    typeof file.type === "string" &&
    typeof file.key === "string" &&
    KEY.test(file.key) &&
    typeof file.at === "number"
  );
}

/** The files of a task, as stored. What isn't a file the app wrote is left out. */
export function filesOf(item: { files?: unknown }): TaskFile[] {
  return Array.isArray(item.files) ? item.files.filter(isTaskFile) : [];
}

/** `items` with `file` attached to the task `itemId`. */
export function withFile(items: Item[], itemId: string, file: TaskFile): Item[] {
  return items.map((item) =>
    item.id === itemId ? { ...item, files: [...filesOf(item).filter((other) => other.id !== file.id), file] } : item
  );
}

/** `items` without the file `fileId` of the task `itemId`. A task without files keeps no list. */
export function withoutFile(items: Item[], itemId: string, fileId: string): Item[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    const files = filesOf(item).filter((file) => file.id !== fileId);
    const rest: Item = { ...item };
    delete rest.files;
    return files.length > 0 ? { ...rest, files } : rest;
  });
}

/** "340 KB", "1,2 MB". */
export function sizeWords(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
