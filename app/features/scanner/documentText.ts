import { cleanImportText } from "./importPayload";
import { ScanError } from "./scanError";

// Reading the text of a document the user picks: a Word file (.docx), or a text
// file (.txt, .md). It happens in the browser: the file never leaves the
// device, and what will be sent (its text) is shown before sending it.

/** The largest file that is read. A meeting's minutes take a few kilobytes. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
/** The `accept` of the file field. */
export const DOCUMENT_ACCEPT =
  ".docx,.txt,.md,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown";

const TOO_LARGE_ERROR = "El archivo pesa más de 2 MB. Pega solo el texto de la reunión.";
const OLD_WORD_ERROR = "Ese formato antiguo de Word (.doc) no sirve: guárdalo como .docx o pega el texto.";
const WRONG_TYPE_ERROR = "Ese formato no sirve. Sube un .docx, un .txt o un .md, o pega el texto.";
const NOT_A_DOCX_ERROR = "Ese archivo no es un documento de Word válido. Guárdalo de nuevo como .docx o pega el texto.";
const UNREADABLE_ERROR = "No se pudo leer el documento. Prueba a pegar el texto.";
const EMPTY_ERROR = "Ese archivo no tiene texto.";
const READER_ERROR = "No se pudo cargar el lector de Word. Revisa tu conexión e inténtalo de nuevo, o pega el texto.";

export type DocumentKind = "docx" | "text";

/** What a file is, by its name: its type is often empty or wrong for these. */
export function documentKind(fileName: string): DocumentKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1].toLowerCase();
  if (extension === "docx") return "docx";
  if (extension === "txt" || extension === "md" || extension === "markdown") return "text";
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** The plain text of the simple HTML that mammoth writes: a line per paragraph,
 *  heading or list item ("- "), and a line per table row with its cells joined
 *  by " | ". A table of «tarea, responsable, fecha» keeps each task next to its
 *  owner that way; read cell by cell they would come apart. */
export function htmlToPlainText(html: string): string {
  const lines: string[] = [];
  let line = "";
  // The next text opens a list item.
  let bullet = false;
  // The cells of each row being read, the outermost table's first. Empty outside a table.
  const rows: string[][] = [];
  const endLine = () => {
    const words = line.replace(/\s+/g, " ").trim();
    line = "";
    if (!words) return;
    const text = bullet ? `- ${words}` : words;
    bullet = false;
    const row = rows[rows.length - 1];
    // Inside a cell, its paragraphs are one piece of the row.
    if (row?.length) row[row.length - 1] = [row[row.length - 1], text].filter(Boolean).join(" ");
    else lines.push(text);
  };

  for (const [, closing, rawTag, text] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>|([^<]+)/gi)) {
    if (text !== undefined) {
      line += decodeEntities(text);
      continue;
    }
    const tag = rawTag.toLowerCase();
    // A line break inside a paragraph starts a line of its own; inside a cell it is a space.
    if (tag === "br") {
      if (rows.length > 0) line += " ";
      else endLine();
    } else if (tag === "s" || tag === "del" || tag === "strike") line += "~~";
    else if (tag === "tr") {
      endLine();
      if (!closing) rows.push([]);
      else {
        const cells = rows.pop() ?? [];
        if (cells.some(Boolean)) {
          line = cells.join(" | ");
          endLine();
        }
      }
    } else if (tag === "td" || tag === "th") {
      endLine();
      if (!closing) rows[rows.length - 1]?.push("");
    } else if (tag === "li") {
      endLine();
      bullet = !closing;
    } else if (/^(?:p|h[1-6]|ul|ol|table|div|blockquote|pre)$/.test(tag)) endLine();
  }
  endLine();
  return lines.join("\n");
}

/** The text of a Word document. mammoth is loaded only here, when a .docx is
 *  picked: it doesn't weigh on the rest of the app. Pictures aren't read. */
export async function extractDocxText(data: ArrayBuffer): Promise<string> {
  let mammoth: typeof import("mammoth");
  try {
    mammoth = (await import("mammoth")).default;
  } catch (err) {
    // Its code is downloaded on first use: without a connection it can't be.
    console.error("[extractDocxText] Failed to load the Word reader:", err);
    throw new ScanError(READER_ERROR);
  }
  // Its browser build reads `arrayBuffer` and its Node build (the tests) `buffer`: both get the same bytes.
  const input = { arrayBuffer: data, buffer: new Uint8Array(data) } as unknown as { arrayBuffer: ArrayBuffer };
  const { value } = await mammoth.convertToHtml(input, {
    convertImage: mammoth.images.imgElement(() => Promise.resolve({ src: "" })),
  });
  return htmlToPlainText(value);
}

/** The text of a .txt or .md file: UTF-8, UTF-16 when it says so, or Windows-1252
 *  when it is neither (an old Notepad file). */
export function decodeTextFile(data: ArrayBuffer): string {
  const [first, second] = new Uint8Array(data.slice(0, 2));
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

/** The part of a File that is read: lets the tests pass their own. */
export interface DocumentFile {
  name: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

/** Reads the text of a picked file, cleaned as it will be counted and sent.
 *  Rejects with a ScanError written for the user. */
export async function readDocumentFile(file: DocumentFile): Promise<string> {
  const kind = documentKind(file.name);
  if (!kind) throw new ScanError(/\.doc$/i.test(file.name.trim()) ? OLD_WORD_ERROR : WRONG_TYPE_ERROR);
  if (file.size > MAX_DOCUMENT_BYTES) throw new ScanError(TOO_LARGE_ERROR);

  let text: string;
  try {
    const data = await file.arrayBuffer();
    if (kind === "docx") {
      // A .docx is a zip: without its first bytes it is something else with that name.
      const head = new Uint8Array(data.slice(0, 4));
      if (head[0] !== 0x50 || head[1] !== 0x4b) throw new ScanError(NOT_A_DOCX_ERROR);
      text = await extractDocxText(data);
    } else {
      text = decodeTextFile(data);
    }
  } catch (err) {
    if (err instanceof ScanError) throw err;
    console.error("[readDocumentFile] Failed to read the document:", err);
    throw new ScanError(kind === "docx" ? NOT_A_DOCX_ERROR : UNREADABLE_ERROR);
  }

  const cleaned = cleanImportText(text);
  if (cleaned === "") throw new ScanError(EMPTY_ERROR);
  return cleaned;
}
