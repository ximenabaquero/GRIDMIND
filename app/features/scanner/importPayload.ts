import { isLocalToday, isRecord, parseTracks } from "./scanPayload";
import type { ScanTrack } from "./scanPayload";

// What the scanner's «WORD / TEXTO» tab sends to app/api/import-tasks, and its
// validation. Shared by the browser and the server: no React, no Supabase, no
// environment.

/** How much of a document goes to Claude. A meeting's minutes fit several times
 *  over; a longer text is cut here, and the user is told before sending it. */
export const MAX_IMPORT_CHARS = 25_000;
/** The whole request. The browser already cuts the text, so only a request that
 *  doesn't come from the app gets near this. */
export const MAX_IMPORT_BODY_LENGTH = 300_000;
export const MAX_ASSIGNEE_LENGTH = 60;

export interface ImportPayload {
  /** The document's text, cleaned and at most MAX_IMPORT_CHARS long. */
  text: string;
  tracks: ScanTrack[];
  /** The user's local date, "YYYY-MM-DD": the server's clock is in another time zone. */
  todayLocal: string;
  /** Its weekday in Spanish ("lunes" … "domingo"). */
  weekdayLocal: string;
  /** The track every task goes to, or null to let the model choose among `tracks`. */
  defaultTrackId: string | null;
  /** Whose tasks to keep, or "" for everybody's. */
  assigneeName: string;
}

export type ImportPayloadResult =
  | { ok: true; payload: ImportPayload }
  | { ok: false; status: 400; error: string };

/** A document's text as it is counted and sent: Unix line breaks, no control or
 *  text-direction characters, no spaces around a line and at most one blank line in a row. */
export function cleanImportText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/[^\P{Cc}\n]/gu, "")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The first MAX_IMPORT_CHARS characters of a text, without cutting a character
 *  in two. `clipped` says whether something was left out. */
export function clipImportText(text: string, max = MAX_IMPORT_CHARS): { text: string; clipped: boolean } {
  if (text.length <= max) return { text, clipped: false };
  // A character outside the basic plane takes two units: the first one alone isn't text.
  const lastUnit = text.charCodeAt(max - 1);
  const end = lastUnit >= 0xd800 && lastUnit <= 0xdbff ? max - 1 : max;
  return { text: text.slice(0, end).trimEnd(), clipped: true };
}

/** A person's name as it is sent: one line, without control characters, cut to
 *  MAX_ASSIGNEE_LENGTH. Anything that isn't text is no name. */
export function cleanAssigneeName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, MAX_ASSIGNEE_LENGTH)
    .trim();
}

/** Validates the parsed JSON body of an import. The errors are shown to the user. */
export function parseImportPayload(body: unknown): ImportPayloadResult {
  if (!isRecord(body)) return { ok: false, status: 400, error: "La solicitud no es válida." };

  const { todayLocal, weekdayLocal, defaultTrackId } = body;
  if (typeof body.text !== "string") return { ok: false, status: 400, error: "Falta el texto del documento." };
  const { text } = clipImportText(cleanImportText(body.text));
  if (text === "") {
    return { ok: false, status: 400, error: "El documento no tiene texto. Pega las notas o sube otro archivo." };
  }

  const tracks = parseTracks(body.tracks);
  if (tracks.length === 0) {
    return { ok: false, status: 400, error: "Necesitas al menos un track activo para extraer tareas." };
  }

  // No track chosen ("Automático") arrives as nothing, null or "".
  const fixed = defaultTrackId === undefined || defaultTrackId === null || defaultTrackId === "" ? null : defaultTrackId;
  if (fixed !== null && !tracks.some((track) => track.id === fixed)) {
    return { ok: false, status: 400, error: "El track elegido ya no está entre tus tracks activos. Elige otro." };
  }

  if (!isLocalToday(todayLocal, weekdayLocal) || typeof weekdayLocal !== "string") {
    return { ok: false, status: 400, error: "La fecha de tu dispositivo no es válida." };
  }

  return {
    ok: true,
    payload: {
      text,
      tracks,
      todayLocal,
      weekdayLocal,
      defaultTrackId: typeof fixed === "string" ? fixed : null,
      assigneeName: cleanAssigneeName(body.assigneeName),
    },
  };
}
