import type { CaptureMode, Track } from "@/app/lib/types";
import { getDayIndexUTC } from "@/app/lib/types";
import { DAY_NAMES, parseDateKey } from "@/app/features/calendar/dateLabels";

// What the scanner sends to app/api/scan-tasks, and its validation. Shared by
// the browser and the server: no React, no Supabase, no environment.

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** ~4 MB of base64 (a photo from compressImage takes far less). */
export const MAX_IMAGE_BASE64_LENGTH = 4_000_000;
/** The whole request: the image plus the tracks. Vercel rejects bodies over 4.5 MB by itself. */
export const MAX_BODY_LENGTH = MAX_IMAGE_BASE64_LENGTH + 100_000;
export const MAX_TRACKS = 50;
const MAX_TRACK_ID_LENGTH = 64;
const MAX_TRACK_NAME_LENGTH = 60;

/** What the model needs to know about a track. */
export interface ScanTrack {
  id: string;
  name: string;
  kind: CaptureMode;
}

export interface ScanPayload {
  imageBase64: string;
  mimeType: ImageMimeType;
  tracks: ScanTrack[];
  /** The user's local date, "YYYY-MM-DD": the server's clock is in another time zone. */
  todayLocal: string;
  /** Its weekday in Spanish ("lunes" … "domingo"). */
  weekdayLocal: string;
}

export type PayloadResult =
  | { ok: true; payload: ScanPayload }
  | { ok: false; status: 400 | 413 | 415; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True for a real "YYYY-MM-DD" calendar date: "2026-02-31" isn't one. */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m0, d] = parseDateKey(value);
  const date = new Date(Date.UTC(y, m0, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m0 && date.getUTCDate() === d;
}

/** Legacy configs may still say kind "practice" (see gridStore's trackKind). */
function toCaptureMode(kind: unknown): CaptureMode {
  return kind === "session-based" || kind === "practice" ? "session-based" : "task-based";
}

export function toScanTracks(tracks: readonly Track[]): ScanTrack[] {
  return tracks.map((t) => ({ id: t.id, name: t.name, kind: toCaptureMode(t.config.kind) }));
}

export function parseTracks(raw: unknown): ScanTrack[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, ScanTrack>();
  for (const track of raw) {
    if (byId.size === MAX_TRACKS) break;
    if (!isRecord(track) || typeof track.id !== "string" || typeof track.name !== "string") continue;
    const { id } = track;
    if (!id || id.length > MAX_TRACK_ID_LENGTH || byId.has(id)) continue;
    byId.set(id, { id, name: track.name.trim().slice(0, MAX_TRACK_NAME_LENGTH), kind: toCaptureMode(track.kind) });
  }
  return [...byId.values()];
}

/** True when `todayLocal` is a real date and `weekdayLocal` is that date's weekday in
 *  Spanish: the model resolves "jueves" from both. */
export function isLocalToday(todayLocal: unknown, weekdayLocal: unknown): todayLocal is string {
  return isDateKey(todayLocal) && weekdayLocal === DAY_NAMES[getDayIndexUTC(...parseDateKey(todayLocal))];
}

function isImageMimeType(value: unknown): value is ImageMimeType {
  return IMAGE_MIME_TYPES.some((type) => type === value);
}

/** Validates the parsed JSON body of a scan. The errors are shown to the user. */
export function parseScanPayload(body: unknown): PayloadResult {
  if (!isRecord(body)) return { ok: false, status: 400, error: "La solicitud no es válida." };

  const { imageBase64, mimeType, todayLocal, weekdayLocal } = body;
  if (!isImageMimeType(mimeType)) {
    return { ok: false, status: 415, error: "Ese formato no sirve. Usa una imagen JPG, PNG o WebP." };
  }
  if (typeof imageBase64 !== "string" || imageBase64 === "") {
    return { ok: false, status: 400, error: "Falta la imagen." };
  }
  if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return { ok: false, status: 413, error: "La imagen es demasiado grande. Prueba con una más pequeña." };
  }
  if (/[^A-Za-z0-9+/=]/.test(imageBase64)) {
    return { ok: false, status: 400, error: "La imagen llegó dañada. Vuelve a elegirla." };
  }

  const tracks = parseTracks(body.tracks);
  if (tracks.length === 0) {
    return { ok: false, status: 400, error: "Necesitas al menos un track activo para escanear tareas." };
  }

  if (!isLocalToday(todayLocal, weekdayLocal) || typeof weekdayLocal !== "string") {
    return { ok: false, status: 400, error: "La fecha de tu dispositivo no es válida." };
  }

  return { ok: true, payload: { imageBase64, mimeType, tracks, todayLocal, weekdayLocal } };
}
