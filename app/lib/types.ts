// ─── Track types ────────────────────────────────────────────────────────────

export type CaptureMode = "task-based" | "session-based";
export type ReflectionLevel = "none" | "optional" | "required";

export interface ReflectionFields {
  hasRating?: boolean;
  hasMetric?: boolean;
  metricLabel?: string;  // e.g. "BPM", "pages", "reps", "km"
  hasNotes?: boolean;
}

export interface TaskModeConfig {
  mustHaveItems: boolean;  // Can't complete until ≥1 item?
}

export interface SessionModeConfig {
  hasTimer: boolean;
  minDuration?: number;    // seconds (optional minimum)
}

/** A task "en bucle": its track gets one on each of `days`, every week. The tasks
 *  themselves are ordinary items of each day's checklist: see app/lib/repeats.ts. */
export interface RepeatRule {
  id: string;
  text: string;
  days: number[];    // 0=Mon … 6=Sun, in order
  start: string;     // "YYYY-MM-DD": the first day it gives a task
  skips?: string[];  // days whose task the user took away: it isn't given again
  was?: string[];    // texts it had before: a task still called that takes the new one
}

/** Help with AI for the tasks of a track: each one offers "Empezar con IA", which writes a
 *  prompt to take to an assistant (app/features/ai-start). Nothing is sent from the app. */
export interface AiAssistConfig {
  on: boolean;
  goal?: string;          // what the track is for, in the user's words: it goes in the prompts
  context?: string;       // what is always true of its work ("a project in production")
  instructions?: string;  // how the assistant should help in this track, always
  approach?: string;      // the kind of help its tasks start with (AI_APPROACHES, app/lib/aiAssist.ts)
}

export interface TrackConfig {
  kind: "task-based" | "session-based";
  reflectionLevel: ReflectionLevel;  // "none", "optional", or "required"
  reflectionFields: ReflectionFields;
  aiAssist?: AiAssistConfig;         // task-based tracks only (app/lib/aiAssist.ts)
  taskMode?: TaskModeConfig;
  sessionMode?: SessionModeConfig;
  repeats?: RepeatRule[];            // task-based tracks only
  followsGym?: boolean;              // a workout of the gym tracker marks its day; undefined = decided by its name (app/lib/gymTrack.ts)
  image?: string;                    // the user's own picture as the icon: a small PNG as a data URL (app/lib/trackImage.ts)
}

export type TrackType = "practice" | "habit" | "effort";

export interface Track {
  id: string;
  name: string;
  type?: TrackType;     // optional: only seeded tracks carry one (see Dashboard practice filter)
  color: string;        // hex color
  icon: string;         // emoji
  weeklyTarget: number; // how many cells appear per week
  config: TrackConfig;
  createdAt: number;    // timestamp
  archivedAt?: number;
  order: number;        // display order in grid
}

// ─── Cell types ──────────────────────────────────────────────────────────────

export type CellStatus = "empty" | "in-progress" | "done" | "ghost";

/** A file attached to a task. The file itself is in the S3 bucket, under `key`: the task
 *  only keeps where it is and what to call it (see app/lib/taskFiles.ts). */
export interface TaskFile {
  id: string;
  /** Its name, as the user reads it. */
  name: string;
  /** Bytes. */
  size: number;
  /** Its media type ("application/pdf"). */
  type: string;
  /** Where it is in the bucket: "u/<user id>/<file id>/<name>". */
  key: string;
  /** When it was attached (ms). */
  at: number;
}

export interface Item {
  id: string;
  text: string;
  done: boolean;
  completedAt?: number;
  /** The files attached to it, if any. */
  files?: TaskFile[];
  /** What the user left in its "Empezar con IA", if anything (app/lib/aiAssist.ts). */
  ai?: TaskAiNotes;
}

/** What the user chose and wrote in "Empezar con IA" for a task. It travels inside the task,
 *  as its files do: it moves with it and is gone with it. Every field is optional. */
export interface TaskAiNotes {
  outcome?: string;   // what they want to have when the task is done
  context?: string;   // context and resources, in their words
  approach?: string;  // the kind of help, when it isn't the track's own (AI_APPROACHES)
  minutes?: number;   // the time they have; none = no limit said
  prompt?: string;    // the prompt as they rewrote it by hand; none = the one the app writes
}

/** Back-compat alias: older code refers to checklist items as "Task". */
export type Task = Item;

export interface Session {
  duration: number;     // seconds
  startedAt: number;    // timestamp
}

export interface Reflection {
  rating?: 1 | 2 | 3 | 4 | 5;
  feeling?: "rough" | "solid" | "flow";
  notes?: string;
  metric?: number;      // BPM, pages, km, etc.
}

export interface Cell {
  id: string;              // `${trackId}_${weekId}_${dayIndex}`
  trackId: string;
  weekId: string;          // "2026-W11" (ISO week)
  dayIndex: number;        // 0=Mon … 6=Sun
  status: CellStatus;
  completedAt?: number;    // timestamp
  items?: Item[];          // for task-based tracks
  session?: Session;       // for session-based tracks
  reflection?: Reflection; // optional captured data from REFLECT phase
}

// ─── Boss Fight ───────────────────────────────────────────────────────────────

/** Outcome of the weekly boss fight. The thresholds live in app/lib/bossTiers.ts. */
export type BossTier = "victory" | "wounded" | "defeat";

export interface Boss {
  name: string;
  emoji: string;
  flavor: string;
}

/** Result of the boss fight of one week. The boss itself is not stored: it comes from
 *  the week (getBossForWeek). Computed by app/lib/bossResults.ts. */
export interface BossResultData {
  weekId: string;       // ISO week "YYYY-Www"
  pct: number;          // Math.round(100 × doneCells / totalTarget); can go past 100 (bonus cells)
  tier: BossTier;       // getBossTier(pct): ≥100 victory · ≥70 wounded · <70 defeat
  doneCells: number;
  totalTarget: number;
}

/** A settled result as stored in `public.boss_results` (one row per user and finished week). */
export interface BossResult extends BossResultData {
  resolvedAt: number;      // ms: when the week was settled
  seenAt: number | null;   // ms: when its result modal was shown; null = not yet (on any device)
}

// ─── Week helpers ─────────────────────────────────────────────────────────────

/** ISO weekday of a UTC-midnight date: 1=Mon … 7=Sun */
function isoWeekday(utcDate: Date): number {
  return utcDate.getUTCDay() || 7;
}

/** ISO 8601 week ID of a UTC-midnight date. The only place with the week-number math:
 *  a week belongs to the year of its Thursday, so W01/W52/W53 can cross New Year. */
function isoWeekId(utcDate: Date): string {
  const thursday = new Date(utcDate);
  thursday.setUTCDate(utcDate.getUTCDate() + 4 - isoWeekday(utcDate));
  const year = thursday.getUTCFullYear();
  const dayOfYear = (thursday.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1;
  return `${year}-W${String(Math.ceil(dayOfYear / 7)).padStart(2, "0")}`;
}

/** Returns "YYYY-Www" for the local calendar date of a given Date */
export function getWeekId(date: Date): string {
  return getWeekIdUTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Returns Monday Date for a given weekId */
export function getMondayOfWeek(weekId: string): Date {
  const [yearStr, weekStr] = weekId.split("-W");
  const year = parseInt(yearStr);
  const week = parseInt(weekStr);
  const jan4 = new Date(Date.UTC(year, 0, 4)); // always in W01
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (isoWeekday(jan4) - 1) + (week - 1) * 7);
  return monday;
}

/** Returns array of 7 dates (Mon–Sun) for a weekId */
export function getWeekDates(weekId: string): Date[] {
  const monday = getMondayOfWeek(weekId);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setUTCDate(monday.getUTCDate() + i);
    return d;
  });
}

/** Returns true if weekId `a` is strictly before weekId `b` (cross-year-safe) */
export function isWeekBefore(a: string, b: string): boolean {
  return getMondayOfWeek(a).getTime() < getMondayOfWeek(b).getTime();
}

/** Offset weekId by n weeks */
export function offsetWeek(weekId: string, n: number): string {
  const monday = getMondayOfWeek(weekId);
  monday.setUTCDate(monday.getUTCDate() + n * 7);
  // monday is a UTC-midnight date: getWeekId would read its local day (Sunday in UTC-N)
  return isoWeekId(monday);
}

/** Returns ISO week ID for a UTC calendar date (year, month 0-indexed, day).
 *  Safe to use with UTC midnight Date objects — does not read local components. */
export function getWeekIdUTC(year: number, month0: number, day: number): string {
  return isoWeekId(new Date(Date.UTC(year, month0, day)));
}

/** Returns day index (0=Mon … 6=Sun) for a UTC calendar date */
export function getDayIndexUTC(year: number, month0: number, day: number): number {
  return isoWeekday(new Date(Date.UTC(year, month0, day))) - 1;
}
