import { isRecord } from "@/app/features/scanner/scanPayload";
import { MAX_TRACK_NAME_LENGTH, cleanLine } from "@/app/features/today-panel/orderDay/orderPayload";
import type { BossTier } from "@/app/lib/types";

// The request and the answer of app/api/week-review (the boss's weekly report), shared
// by the server and the browser.
//
// What leaves the browser is deliberately small: the names of the tracks and NUMBERS
// about the finished week. No task text is sent. It keeps the request cheap (a few
// hundred tokens) and keeps what the user wrote in their tasks out of it.

export const MAX_REVIEW_TRACKS = 12;
export const MAX_BOSS_NAME_LENGTH = 40;
/** MAX_REVIEW_TRACKS tracks at their longest are some 4 KB of JSON. */
export const MAX_REVIEW_BODY_LENGTH = 16_000;

/** One track in the finished week. */
export interface ReviewTrack {
  name: string;
  /** Days a week it aims for (1–7). */
  target: number;
  /** Monday … Sunday: whether that day was done. Always seven. */
  days: boolean[];
  /** Weeks in a row meeting its target. */
  streak: number;
}

/** The gym tracker's numbers for that week, when it is connected. */
export interface ReviewGym {
  goalDays: number;
  completedDays: number;
  streakWeeks: number;
  volumeKg: number;
  previousVolumeKg: number | null;
  /** How many personal records were beaten. */
  records: number;
}

export interface WeekReviewPayload {
  /** The finished ISO week, "2026-W51". */
  weekId: string;
  /** Done days over the sum of the targets, in percent. May pass 100. */
  pct: number;
  tier: BossTier;
  /** The week before, if it was settled. */
  previousPct: number | null;
  /** The boss's name. May be empty. */
  boss: string;
  tracks: ReviewTrack[];
  gym: ReviewGym | null;
}

/** The report: four short lines in Spanish. */
export interface WeekReview {
  /** What went best. */
  good: string;
  /** What fell behind the most. */
  slipped: string;
  /** One concrete adjustment for next week. */
  next: string;
  /** A line said by the boss, in character. May be empty. */
  bossLine: string;
}

export type ParsedReviewPayload =
  | { ok: true; payload: WeekReviewPayload }
  | { ok: false; status: number; error: string };

const BAD_REQUEST_ERROR = "La solicitud no es válida.";
const TOO_MANY_ERROR = `El resumen semanal admite ${MAX_REVIEW_TRACKS} tracks como mucho.`;
const NO_TRACKS_ERROR = "Hace falta al menos un track para resumir la semana.";

const WEEK_ID = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const TIERS: readonly BossTier[] = ["victory", "wounded", "defeat"];

/** `value` as a whole number between `min` and `max`, or null. A fraction is not rounded: it is a bad request. */
function wholeNumber(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

/** `value` as a finite amount from 0 on, capped at `max` and rounded to one decimal, or null. */
function amount(value: unknown, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(Math.min(value, max) * 10) / 10;
}

function parseTrack(item: unknown): ReviewTrack | null {
  if (!isRecord(item)) return null;
  const { name, days } = item;
  const target = wholeNumber(item.target, 1, 7);
  const streak = wholeNumber(item.streak, 0, 9999);
  if (typeof name !== "string" || target === null || streak === null) return null;
  if (!Array.isArray(days) || days.length !== 7 || days.some((day) => typeof day !== "boolean")) return null;
  return { name: cleanLine(name, MAX_TRACK_NAME_LENGTH) || "Sin nombre", target, days: [...days], streak };
}

function parseGym(item: unknown): ReviewGym | null {
  if (!isRecord(item)) return null;
  const goalDays = wholeNumber(item.goalDays, 1, 7);
  const completedDays = wholeNumber(item.completedDays, 0, 7);
  const streakWeeks = wholeNumber(item.streakWeeks, 0, 9999);
  const volumeKg = amount(item.volumeKg, 9_999_999);
  const records = wholeNumber(item.records, 0, 99);
  const previousVolumeKg = item.previousVolumeKg == null ? null : amount(item.previousVolumeKg, 9_999_999);
  if (goalDays === null || completedDays === null || streakWeeks === null || volumeKg === null || records === null) return null;
  if (item.previousVolumeKg != null && previousVolumeKg === null) return null;
  return { goalDays, completedDays, streakWeeks, volumeKg, previousVolumeKg, records };
}

/** Checks the body of a request: only the known fields are kept, with their texts
 *  cleaned and their numbers inside their ranges. Anything else is a bad request. */
export function parseReviewPayload(body: unknown): ParsedReviewPayload {
  const bad: ParsedReviewPayload = { ok: false, status: 400, error: BAD_REQUEST_ERROR };
  if (!isRecord(body) || !Array.isArray(body.tracks)) return bad;
  const { weekId, tier, boss } = body;
  if (typeof weekId !== "string" || !WEEK_ID.test(weekId)) return bad;
  if (!TIERS.includes(tier as BossTier)) return bad;
  const pct = wholeNumber(body.pct, 0, 999);
  const previousPct = body.previousPct == null ? null : wholeNumber(body.previousPct, 0, 999);
  if (pct === null || (body.previousPct != null && previousPct === null)) return bad;
  if (boss != null && typeof boss !== "string") return bad;

  if (body.tracks.length === 0) return { ok: false, status: 400, error: NO_TRACKS_ERROR };
  if (body.tracks.length > MAX_REVIEW_TRACKS) return { ok: false, status: 400, error: TOO_MANY_ERROR };
  const tracks: ReviewTrack[] = [];
  for (const item of body.tracks) {
    const track = parseTrack(item);
    if (!track) return bad;
    tracks.push(track);
  }

  const gym = body.gym == null ? null : parseGym(body.gym);
  if (body.gym != null && gym === null) return bad;

  return {
    ok: true,
    payload: {
      weekId,
      pct,
      tier: tier as BossTier,
      previousPct,
      boss: typeof boss === "string" ? cleanLine(boss, MAX_BOSS_NAME_LENGTH) : "",
      tracks,
      gym,
    },
  };
}
